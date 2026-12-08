"""Email address checks beyond the format."""

from email_validator import EmailNotValidError, validate_email


def accepts_mail(email: str) -> bool:
    """False when the address is malformed or its domain can't receive email. A DNS outage doesn't reject anyone."""
    try:
        validate_email(email, check_deliverability=True, timeout=3)
    except EmailNotValidError:
        return False
    return True
