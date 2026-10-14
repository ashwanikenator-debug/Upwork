"""Install verified SMTP settings from stdin in the server-only .env. Never logs secrets."""
import json
import os
from pathlib import Path
import sys
import tempfile

def main():
    settings = json.load(sys.stdin)
    if not all(settings.get(k) for k in ('host', 'port', 'user', 'pass', 'from')):
        raise ValueError('Incomplete settings')
    if settings['port'] not in (465, 587):
        raise ValueError('TLS SMTP port required')
    values = {
        'ACCOUNT_EMAIL_ENABLED': 'true' if '--enable' in sys.argv else 'false',
        'ACCOUNT_SMTP_HOST': settings['host'], 'ACCOUNT_SMTP_PORT': str(settings['port']),
        'ACCOUNT_SMTP_USER': settings['user'], 'ACCOUNT_SMTP_PASS': settings['pass'],
        'ACCOUNT_SMTP_FROM': settings['from'],
    }
    for value in values.values():
        if any(char in value for char in ('\r', '\n', '\0')):
            raise ValueError('Invalid setting')
    path = Path(__file__).resolve().with_name('.env')
    if not path.is_file():
        raise ValueError('Existing deployment .env required')
    original = path.read_text()
    lines = [line for line in original.splitlines() if line.split('=', 1)[0].strip() not in values]
    # Compose single quotes preserve $, # and spaces; escape embedded quotes.
    lines += [key + "='" + value.replace("'", "\\'") + "'" for key, value in values.items()]
    fd, temp_path = tempfile.mkstemp(prefix='.account-mail-', dir=path.parent)
    try:
        os.fchmod(fd, 0o600)
        with os.fdopen(fd, 'w') as output:
            output.write('\n'.join(lines) + '\n')
        os.replace(temp_path, path)
    finally:
        if os.path.exists(temp_path):
            os.unlink(temp_path)
    print('Account SMTP configuration saved securely. Report email settings unchanged.')

try:
    main()
except Exception:
    print('Account SMTP configuration failed; no secret details logged.', file=sys.stderr)
    sys.exit(1)
