from datetime import timedelta

from django.utils import timezone
from rest_framework import serializers

from .models import Document, EvalResult, EvalRun, PendingAction, Workflow, WorkflowStep


class DocumentSerializer(serializers.ModelSerializer):
    uploaded_by = serializers.CharField(source="uploaded_by.username", read_only=True, default=None)
    chunk_count = serializers.IntegerField(source="chunks.count", read_only=True)

    class Meta:
        model = Document
        fields = ["id", "title", "filename", "uploaded_by", "chunk_count", "created_at"]


class PendingActionSerializer(serializers.ModelSerializer):
    candidate_name = serializers.CharField(source="candidate.full_name", read_only=True)
    candidate_stage = serializers.CharField(source="candidate.stage", read_only=True)
    job_title = serializers.CharField(source="candidate.job.title", read_only=True, default=None)
    requested_by = serializers.CharField(source="requested_by.username", read_only=True)
    workflow_state = serializers.SerializerMethodField()

    class Meta:
        model = PendingAction
        fields = ["id", "candidate", "candidate_name", "candidate_stage", "job_title", "changes", "previous",
                  "reason", "requested_by", "workflow", "workflow_state", "status", "error", "created_at",
                  "decided_at"]

    def get_workflow_state(self, obj):
        wf = obj.workflow
        return {"status": wf.status, "approval_status": wf.approval_status} if wf else None


class WorkflowStepSerializer(serializers.ModelSerializer):
    class Meta:
        model = WorkflowStep
        fields = ["index", "tool", "arguments", "ok", "summary", "output", "plan_step", "duration_ms", "created_at"]


class WorkflowSerializer(serializers.ModelSerializer):
    user = serializers.CharField(source="user.username", read_only=True)
    steps = WorkflowStepSerializer(many=True, read_only=True)
    actions = PendingActionSerializer(many=True, read_only=True)
    limits = serializers.SerializerMethodField()

    class Meta:
        model = Workflow
        fields = ["id", "user", "conversation_id", "instruction", "plan", "current_step", "status",
                  "approval_status", "answer", "sources", "error", "llm_calls", "tool_calls", "limits",
                  "started_at", "finished_at", "steps", "actions"]

    def get_limits(self, obj):
        from .agent import MAX_SECONDS, MAX_STEPS, MAX_TOOL_CALLS
        return {"reasoning_steps": MAX_STEPS, "tool_calls": MAX_TOOL_CALLS, "seconds": MAX_SECONDS}


# A run with no finish time after this long was cut off (server restarted, request dropped): it will never finish.
RUN_GIVE_UP_AFTER = timedelta(minutes=30)


class EvalRunSerializer(serializers.ModelSerializer):
    started_by = serializers.CharField(source="started_by.username", read_only=True, default=None)
    state = serializers.SerializerMethodField()
    progress = serializers.SerializerMethodField()

    class Meta:
        model = EvalRun
        fields = ["id", "suite", "started_by", "started_at", "finished_at", "model_name", "llm_configured", "summary",
                  "state", "progress"]

    def get_state(self, run):
        if run.finished_at:
            return "finished"
        return "running" if timezone.now() - run.started_at < RUN_GIVE_UP_AFTER else "unfinished"

    def get_progress(self, run):
        done = getattr(run, "done_count", None)
        if done is None:
            done = len(run.results.all())
        return {"done": done, "planned": run.summary.get("planned", run.summary.get("cases", done))}


class EvalResultSerializer(serializers.ModelSerializer):
    class Meta:
        model = EvalResult
        exclude = ["run"]


class EvalRunDetailSerializer(EvalRunSerializer):
    results = EvalResultSerializer(many=True, read_only=True)

    class Meta(EvalRunSerializer.Meta):
        fields = EvalRunSerializer.Meta.fields + ["results"]
