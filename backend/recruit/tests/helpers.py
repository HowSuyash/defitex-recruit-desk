from django.contrib.auth import get_user_model

from recruit.models import Candidate, Job, Profile, Role


def make_user(username, role):
    user = get_user_model().objects.create_user(username=username, password="pw-12345")
    Profile.objects.create(user=user, role=role)
    return user


def make_world():
    """Two recruiters with one job each, an admin, a viewer, and one candidate per job."""
    admin = make_user("admin", Role.ADMIN)
    riya = make_user("riya", Role.RECRUITER)
    kabir = make_user("kabir", Role.RECRUITER)
    viewer = make_user("meera", Role.VIEWER)
    backend = Job.objects.create(title="Backend Engineer", recruiter=riya)
    frontend = Job.objects.create(title="Frontend Developer", recruiter=kabir)
    priya = Candidate.objects.create(full_name="Priya Nair", email="priya@example.com", job=backend,
                                     stage="screening", notice_period_days=30)
    rohan = Candidate.objects.create(full_name="Rohan Das", email="rohan@example.com", job=frontend,
                                     stage="interview", notice_period_days=90)
    return {"admin": admin, "riya": riya, "kabir": kabir, "viewer": viewer,
            "backend": backend, "frontend": frontend, "priya": priya, "rohan": rohan}
