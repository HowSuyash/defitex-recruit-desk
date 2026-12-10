"""
Who may change what. These rules are the single source of truth: the REST API,
the CSV import and the assistant's approved actions all call into them, so the
chatbot can never do something the user could not do by hand.
"""

from rest_framework.exceptions import PermissionDenied
from rest_framework.permissions import SAFE_METHODS, BasePermission

from .models import Profile, Role


def role_of(user) -> str:
    if not user or not user.is_authenticated:
        return ""
    if user.is_superuser:
        return Role.ADMIN
    profile = Profile.objects.filter(user=user).first()
    return profile.role if profile else Role.VIEWER


def is_admin(user) -> bool:
    return role_of(user) == Role.ADMIN


def can_edit_candidate(user, candidate) -> bool:
    role = role_of(user)
    if role == Role.ADMIN:
        return True
    if role == Role.RECRUITER:
        return candidate.job is not None and candidate.job.recruiter_id == user.id
    return False


def can_add_candidate_to_job(user, job) -> bool:
    role = role_of(user)
    if role == Role.ADMIN:
        return True
    if role == Role.RECRUITER:
        return job is not None and job.recruiter_id == user.id
    return False


def ensure_can_edit_candidate(user, candidate):
    if can_edit_candidate(user, candidate):
        return
    role = role_of(user)
    if role == Role.RECRUITER:
        raise PermissionDenied(
            f"You can only change candidates on jobs you own. {candidate.full_name} is not on one of your jobs."
        )
    raise PermissionDenied("Your role is read-only, so you cannot change candidates.")


class IsAdminOrReadOnly(BasePermission):
    def has_permission(self, request, view):
        return request.method in SAFE_METHODS or is_admin(request.user)


class IsAdminOrRecruiterOrReadOnly(BasePermission):
    def has_permission(self, request, view):
        return request.method in SAFE_METHODS or role_of(request.user) in (Role.ADMIN, Role.RECRUITER)
