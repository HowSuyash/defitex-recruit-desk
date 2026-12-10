from django.contrib.auth import get_user_model
from rest_framework import serializers

from .models import Activity, Candidate, Job
from .permissions import can_edit_candidate, role_of

User = get_user_model()


class UserSerializer(serializers.ModelSerializer):
    role = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = ["id", "username", "first_name", "role"]

    def get_role(self, user):
        return role_of(user)


class JobSerializer(serializers.ModelSerializer):
    recruiter_name = serializers.CharField(source="recruiter.username", read_only=True, default=None)
    candidate_count = serializers.IntegerField(read_only=True, default=0)

    class Meta:
        model = Job
        fields = ["id", "title", "department", "location", "status", "description",
                  "required_skills", "preferred_skills", "min_experience_years", "qualifications",
                  "recruiter", "recruiter_name", "candidate_count", "created_at"]


class ActivityFeedSerializer(serializers.ModelSerializer):
    """Activity across all candidates, for the audit log page."""

    actor = serializers.CharField(source="actor.username", read_only=True, default=None)
    candidate_name = serializers.CharField(source="candidate.full_name", read_only=True)

    class Meta:
        model = Activity
        fields = ["id", "candidate", "candidate_name", "actor", "via", "summary", "changes", "created_at"]


class ActivitySerializer(serializers.ModelSerializer):
    actor = serializers.CharField(source="actor.username", read_only=True, default=None)

    class Meta:
        model = Activity
        fields = ["id", "actor", "via", "summary", "changes", "created_at"]


class CandidateSerializer(serializers.ModelSerializer):
    job_title = serializers.CharField(source="job.title", read_only=True, default=None)
    can_edit = serializers.SerializerMethodField()

    class Meta:
        model = Candidate
        fields = ["id", "full_name", "email", "phone", "job", "job_title", "stage", "experience_years",
                  "notice_period_days", "location", "skills", "source", "applied_on", "education", "notes",
                  "can_edit", "stage_changed_at", "created_at", "updated_at"]
        read_only_fields = ["stage_changed_at", "created_at", "updated_at"]

    def get_can_edit(self, candidate):
        request = self.context.get("request")
        return bool(request and can_edit_candidate(request.user, candidate))


class CandidateDetailSerializer(CandidateSerializer):
    activities = ActivitySerializer(many=True, read_only=True)

    class Meta(CandidateSerializer.Meta):
        fields = CandidateSerializer.Meta.fields + ["resume_text", "activities"]


class CandidateWriteSerializer(CandidateSerializer):
    """Create/update also accepts resume text (from a reviewed resume upload)."""

    class Meta(CandidateSerializer.Meta):
        fields = CandidateSerializer.Meta.fields + ["resume_text"]
