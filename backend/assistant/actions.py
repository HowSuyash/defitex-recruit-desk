"""Approving or rejecting what the assistant proposed."""

from django.db import transaction
from django.utils import timezone
from rest_framework import status
from rest_framework.exceptions import APIException, PermissionDenied, ValidationError

from recruit.models import Activity, Candidate
from recruit.services import update_candidate

from .models import PendingAction


class Conflict(APIException):
    status_code = status.HTTP_409_CONFLICT
    default_detail = "The candidate changed after this was proposed."


def _error_text(exc: APIException) -> str:
    detail = exc.detail
    if isinstance(detail, dict):
        return " ".join(str(v[0] if isinstance(v, list) else v) for v in detail.values())
    if isinstance(detail, list):
        return " ".join(str(v) for v in detail)
    return str(detail)


def _ensure_decidable(user, action: PendingAction):
    if action.requested_by_id != user.id:
        raise PermissionDenied("Only the person who asked for this change can approve or reject it.")
    if action.status != PendingAction.Status.PENDING:
        raise ValidationError(f"This proposal is already {action.get_status_display().lower()}.")


def approve(user, action: PendingAction) -> PendingAction:
    """
    Apply a proposal. Permissions and stage rules are checked again here, with
    the current data, because they may have changed since the proposal was made
    (the job was reassigned, someone else moved the candidate, and so on).
    """
    _ensure_decidable(user, action)
    try:
        with transaction.atomic():
            candidate = Candidate.objects.select_for_update().select_related("job").get(pk=action.candidate_id)
            stale = [f for f, old in action.previous.items() if getattr(candidate, f) != old]
            if stale:
                raise Conflict(
                    f"{candidate.full_name}'s {', '.join(s.replace('_', ' ') for s in stale)} changed after this "
                    "was proposed. Ask the assistant again with the current data."
                )
            update_candidate(user, candidate, action.changes, via=Activity.Via.ASSISTANT)
    except APIException as exc:
        action.status = PendingAction.Status.FAILED
        action.error = _error_text(exc)[:500]
        action.decided_at = timezone.now()
        action.save(update_fields=["status", "error", "decided_at"])
        raise
    action.status = PendingAction.Status.APPLIED
    action.decided_at = timezone.now()
    action.save(update_fields=["status", "decided_at"])
    return action


def reject(user, action: PendingAction) -> PendingAction:
    _ensure_decidable(user, action)
    action.status = PendingAction.Status.REJECTED
    action.decided_at = timezone.now()
    action.save(update_fields=["status", "decided_at"])
    return action
