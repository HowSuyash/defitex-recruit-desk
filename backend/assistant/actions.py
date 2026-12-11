"""
Approving or rejecting what the assistant proposed.

Every decision goes through here, and every change it applies goes through
recruit.services.update_candidate, the same path as a manual edit.

Guarantees:
- only the user who asked can decide on a proposal;
- a proposal is decided exactly once: the PENDING -> decided switch is a single
  conditional UPDATE, so two clicks (or two tabs) cannot both apply it;
- permissions and stage rules are checked again at approval time, with current data;
- if a field the proposal touches changed since it was made, nothing is applied (409).
"""

from django.db import transaction
from django.utils import timezone
from rest_framework import status
from rest_framework.exceptions import APIException, PermissionDenied

from recruit.models import Activity, Candidate
from recruit.services import update_candidate

from .models import PendingAction


class Conflict(APIException):
    status_code = status.HTTP_409_CONFLICT
    default_detail = "The candidate changed after this was proposed."


class AlreadyDecided(APIException):
    status_code = status.HTTP_409_CONFLICT
    default_detail = "This proposal has already been decided."


def _error_text(exc: APIException) -> str:
    detail = exc.detail
    if isinstance(detail, dict):
        return " ".join(str(v[0] if isinstance(v, list) else v) for v in detail.values())
    if isinstance(detail, list):
        return " ".join(str(v) for v in detail)
    return str(detail)


def _ensure_owner(user, action: PendingAction):
    if action.requested_by_id != user.id:
        raise PermissionDenied("Only the person who asked for this change can approve or reject it.")


def _claim(action: PendingAction, new_status: str) -> None:
    """Move PENDING -> new_status in one conditional UPDATE. Fails if anyone decided it first."""
    claimed = PendingAction.objects.filter(pk=action.pk, status=PendingAction.Status.PENDING).update(
        status=new_status, decided_at=timezone.now())
    if not claimed:
        current = PendingAction.objects.get(pk=action.pk)
        raise AlreadyDecided(f"This proposal is already {current.get_status_display().lower()}.")


def _after_decision(action: PendingAction) -> PendingAction:
    action.refresh_from_db()
    if action.workflow_id:
        action.workflow.refresh_approval()
    return action


def approve(user, action: PendingAction) -> PendingAction:
    """
    Apply a proposal. Permissions and stage rules are checked again here, with
    the current data, because they may have changed since the proposal was made
    (the job was reassigned, someone else moved the candidate, and so on).
    """
    _ensure_owner(user, action)
    try:
        with transaction.atomic():
            # Claim first: a second approval of the same proposal stops here. If anything
            # below fails, the transaction rolls the claim back and we record the failure.
            _claim(action, PendingAction.Status.APPLIED)
            # of=("self",): lock only the candidate row. Postgres refuses FOR UPDATE on the nullable side of the
            # job join (SQLite ignores FOR UPDATE, so only Postgres shows it).
            candidate = Candidate.objects.select_for_update(of=("self",)).select_related("job").get(pk=action.candidate_id)
            stale = [f for f, old in action.previous.items() if getattr(candidate, f) != old]
            if stale:
                raise Conflict(
                    f"{candidate.full_name}'s {', '.join(s.replace('_', ' ') for s in stale)} changed after this "
                    "was proposed. Ask the assistant again with the current data."
                )
            update_candidate(user, candidate, action.changes, via=Activity.Via.ASSISTANT)
    except AlreadyDecided:
        raise
    except APIException as exc:
        PendingAction.objects.filter(pk=action.pk, status=PendingAction.Status.PENDING).update(
            status=PendingAction.Status.FAILED, error=_error_text(exc)[:500], decided_at=timezone.now())
        _after_decision(action)
        raise
    return _after_decision(action)


def reject(user, action: PendingAction) -> PendingAction:
    _ensure_owner(user, action)
    _claim(action, PendingAction.Status.REJECTED)
    return _after_decision(action)
