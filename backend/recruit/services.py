"""
All writes to candidates go through here, whether they come from a form in the
app, a CSV import or an approved assistant action. One path means one set of
rules and one audit log.
"""

from datetime import date
from decimal import Decimal

from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import transaction
from django.utils import timezone
from rest_framework.exceptions import PermissionDenied, ValidationError

from .models import STAGE_ORDER, Activity, Candidate, Stage
from .permissions import can_add_candidate_to_job, ensure_can_edit_candidate, is_admin

TERMINAL_STAGES = {Stage.HIRED, Stage.REJECTED}


def check_stage_transition(user, old: str, new: str):
    """Raise ValidationError unless `user` may move a candidate from `old` to `new`."""
    if new not in Stage.values:
        raise ValidationError({"stage": f"Unknown stage '{new}'. Use one of: {', '.join(Stage.values)}."})
    if old == new:
        raise ValidationError({"stage": f"Candidate is already in {new}."})
    if is_admin(user):
        return  # admins may correct mistakes in any direction
    if old in TERMINAL_STAGES:
        raise ValidationError({"stage": f"{Stage(old).label} is a final stage. Ask an admin to reopen it."})
    if new == Stage.REJECTED:
        return
    if STAGE_ORDER.index(new) < STAGE_ORDER.index(old):
        raise ValidationError({"stage": "Only admins can move a candidate back to an earlier stage."})


def _jsonable(value):
    if isinstance(value, Decimal):
        return float(value)
    if isinstance(value, date):
        return value.isoformat()
    if hasattr(value, "pk"):
        return str(value)
    return value


def append_note(existing: str, note: str, user) -> str:
    stamp = timezone.localtime().strftime("%Y-%m-%d")
    line = f"[{stamp} {user.username}] {note.strip()}"
    return f"{existing.rstrip()}\n{line}".strip()


@transaction.atomic
def update_candidate(user, candidate: Candidate, data: dict, via: str = Activity.Via.UI) -> Candidate:
    """
    Apply `data` (field -> new value) to `candidate` after checking permissions.

    The special key `append_note` adds a dated line to notes instead of replacing them.
    """
    ensure_can_edit_candidate(user, candidate)

    if "job" in data and data["job"] != candidate.job:
        if not can_add_candidate_to_job(user, data["job"]):
            raise PermissionDenied("You can only move candidates onto jobs you own.")

    if "stage" in data and data["stage"] != candidate.stage:
        check_stage_transition(user, candidate.stage, data["stage"])

    changes = {}
    for field, new in data.items():
        if field == "append_note":
            if new and str(new).strip():
                old_notes = candidate.notes
                candidate.notes = append_note(candidate.notes, str(new), user)
                changes["notes"] = [old_notes, candidate.notes]
            continue
        old = getattr(candidate, field)
        if old != new:
            setattr(candidate, field, new)
            changes[field] = [_jsonable(old), _jsonable(new)]

    if not changes:
        return candidate

    if "stage" in changes:
        candidate.stage_changed_at = timezone.now()

    try:
        candidate.full_clean(exclude=["job"])
    except DjangoValidationError as exc:
        raise ValidationError(exc.message_dict)
    candidate.save()

    if "stage" in changes:
        summary = f"Moved from {Stage(changes['stage'][0]).label} to {Stage(changes['stage'][1]).label}"
    else:
        summary = "Updated " + ", ".join(f.replace("_", " ") for f in changes)
    Activity.objects.create(candidate=candidate, actor=user, via=via, summary=summary, changes=changes)
    return candidate
