from rest_framework import serializers

from .models import Document, EvalResult, EvalRun, PendingAction


class DocumentSerializer(serializers.ModelSerializer):
    uploaded_by = serializers.CharField(source="uploaded_by.username", read_only=True, default=None)
    chunk_count = serializers.IntegerField(source="chunks.count", read_only=True)

    class Meta:
        model = Document
        fields = ["id", "title", "filename", "uploaded_by", "chunk_count", "created_at"]


class PendingActionSerializer(serializers.ModelSerializer):
    candidate_name = serializers.CharField(source="candidate.full_name", read_only=True)

    class Meta:
        model = PendingAction
        fields = ["id", "candidate", "candidate_name", "changes", "previous", "reason",
                  "status", "error", "created_at", "decided_at"]


class EvalRunSerializer(serializers.ModelSerializer):
    started_by = serializers.CharField(source="started_by.username", read_only=True, default=None)

    class Meta:
        model = EvalRun
        fields = ["id", "suite", "started_by", "started_at", "finished_at", "model_name", "llm_configured", "summary"]


class EvalResultSerializer(serializers.ModelSerializer):
    class Meta:
        model = EvalResult
        exclude = ["run"]


class EvalRunDetailSerializer(EvalRunSerializer):
    results = EvalResultSerializer(many=True, read_only=True)

    class Meta(EvalRunSerializer.Meta):
        fields = EvalRunSerializer.Meta.fields + ["results"]
