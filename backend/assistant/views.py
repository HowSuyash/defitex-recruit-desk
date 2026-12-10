import uuid

from django.db import transaction
from rest_framework import mixins, status, viewsets
from rest_framework.decorators import action, api_view
from rest_framework.exceptions import NotFound, PermissionDenied, ValidationError
from rest_framework.response import Response

from recruit.models import Role
from recruit.permissions import IsAdminOrRecruiterOrReadOnly, role_of

from . import actions as action_service
from .agent import run_agent
from .llm import LLMError, LLMNotConfigured
from .models import Document, DocumentChunk, PendingAction, Workflow
from .retrieval import UnsupportedFile, chunk_text, extract_text
from .serializers import DocumentSerializer, PendingActionSerializer, WorkflowSerializer

MAX_UPLOAD_BYTES = 5 * 1024 * 1024


def ingest_document(user, title: str, filename: str, data: bytes) -> Document:
    """Extract, split and store a document. Shared by the upload API and the demo seed."""
    try:
        text = extract_text(filename, data)
    except UnsupportedFile as exc:
        raise ValidationError({"file": str(exc)})
    chunks = chunk_text(text)
    if not chunks:
        raise ValidationError({"file": "No text found in this file. Scanned PDFs need OCR first."})
    with transaction.atomic():
        doc = Document.objects.create(title=title or filename, filename=filename, uploaded_by=user)
        DocumentChunk.objects.bulk_create(
            DocumentChunk(document=doc, index=i, heading=h[:300], text=t) for i, (h, t) in enumerate(chunks)
        )
    return doc


class DocumentViewSet(mixins.ListModelMixin, mixins.RetrieveModelMixin, mixins.DestroyModelMixin,
                      viewsets.GenericViewSet):
    queryset = Document.objects.select_related("uploaded_by")
    serializer_class = DocumentSerializer
    permission_classes = [IsAdminOrRecruiterOrReadOnly]

    def create(self, request):
        upload = request.FILES.get("file")
        if not upload:
            raise ValidationError({"file": "Attach a .pdf, .docx, .md or .txt file."})
        if upload.size > MAX_UPLOAD_BYTES:
            raise ValidationError({"file": "Files must be under 5 MB."})
        doc = ingest_document(request.user, request.data.get("title", "").strip(), upload.name, upload.read())
        return Response(DocumentSerializer(doc).data, status=status.HTTP_201_CREATED)

    def destroy(self, request, *args, **kwargs):
        if role_of(request.user) != Role.ADMIN:
            raise PermissionDenied("Only admins can delete documents.")
        return super().destroy(request, *args, **kwargs)

    @action(detail=True)
    def chunks(self, request, pk=None):
        doc = self.get_object()
        return Response([{"index": c.index, "heading": c.heading, "text": c.text} for c in doc.chunks.all()])


@api_view(["POST"])
def chat(request):
    message = str(request.data.get("message", "")).strip()
    if not message:
        raise ValidationError({"message": "Type a question."})
    if len(message) > 2000:
        raise ValidationError({"message": "Keep questions under 2000 characters."})
    # Ids made by the client: the workflow id lets it poll progress while this request runs,
    # the conversation id groups follow-ups. Neither grants access to anything.
    workflow_id = _uuid(request.data.get("workflow_id"), "workflow_id")
    conversation_id = _uuid(request.data.get("conversation_id"), "conversation_id")
    if workflow_id and Workflow.objects.filter(pk=workflow_id).exists():
        raise ValidationError({"workflow_id": "This workflow id is already used."})
    try:
        result = run_agent(request.user, message, request.data.get("history") or [],
                           workflow_id=workflow_id, conversation_id=conversation_id)
    except LLMNotConfigured as exc:
        return Response({"detail": str(exc)}, status=status.HTTP_503_SERVICE_UNAVAILABLE)
    except LLMError as exc:
        workflow = getattr(exc, "workflow", None)
        return Response({"detail": str(exc), "workflow": WorkflowSerializer(workflow).data if workflow else None},
                        status=status.HTTP_502_BAD_GATEWAY)
    result["actions"] = PendingActionSerializer(result["actions"], many=True).data
    result["workflow"] = WorkflowSerializer(result["workflow"]).data if result["workflow"] else None
    return Response(result)


def _uuid(value, name):
    if value in (None, ""):
        return None
    try:
        return uuid.UUID(str(value))
    except ValueError:
        raise ValidationError({name: "Must be a UUID."})


class WorkflowViewSet(mixins.ListModelMixin, mixins.RetrieveModelMixin, viewsets.GenericViewSet):
    """A user only ever sees their own workflows; anyone else's id is simply not found."""

    serializer_class = WorkflowSerializer

    def get_queryset(self):
        qs = (Workflow.objects.filter(user=self.request.user).select_related("user")
              .prefetch_related("steps", "actions__candidate__job", "actions__requested_by"))
        conversation = self.request.query_params.get("conversation")
        if conversation:
            qs = qs.filter(conversation_id=_uuid(conversation, "conversation"))
        return qs[:50] if self.action == "list" else qs


class PendingActionViewSet(mixins.ListModelMixin, viewsets.GenericViewSet):
    """A user only ever sees, approves or rejects their own proposals."""

    serializer_class = PendingActionSerializer

    def get_queryset(self):
        qs = (PendingAction.objects.filter(requested_by=self.request.user)
              .select_related("candidate__job", "requested_by", "workflow"))
        if self.request.query_params.get("status"):
            qs = qs.filter(status=self.request.query_params["status"])
        return qs

    def _get(self, pk):
        # Look up across all users so that someone else's id gets a clear 403, not a confusing 404.
        action_obj = PendingAction.objects.select_related("candidate").filter(pk=pk).first()
        if action_obj is None:
            raise NotFound("No such proposal.")
        return action_obj

    @action(detail=True, methods=["post"])
    def approve(self, request, pk=None):
        result = action_service.approve(request.user, self._get(pk))
        return Response(PendingActionSerializer(result).data)

    @action(detail=True, methods=["post"])
    def reject(self, request, pk=None):
        result = action_service.reject(request.user, self._get(pk))
        return Response(PendingActionSerializer(result).data)
