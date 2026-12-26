from email.message import EmailMessage
import logging
import smtplib
import ssl


logger = logging.getLogger(__name__)


def send(config, recipient, subject, body):
    if not config.reset_mail_configured:
        raise OSError("Account email is unavailable.")
    message = EmailMessage()
    message["From"] = config.smtp_from
    message["To"] = recipient
    message["Subject"] = subject
    message.set_content(body)
    with smtplib.SMTP_SSL(config.smtp_host, config.smtp_port, timeout=10,
                          context=ssl.create_default_context()) as mail:
        if config.smtp_username:
            mail.login(config.smtp_username, config.smtp_password)
        mail.send_message(message)


def notify(config, recipient, event):
    try:
        send(config, recipient, "SignSpeakPK account security notice",
             f"{event}\n\nIf you did not expect this change, contact SignSpeakPK support.")
    except (OSError, ValueError):
        logger.warning("Account security notification delivery failed.")
