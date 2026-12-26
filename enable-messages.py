"""Allow authors to remove their own messages or edit only the body."""
import json
import subprocess
import urllib.request
from pathlib import Path
from datetime import datetime

URL = "https://ryadom-6340a-default-rtdb.europe-west1.firebasedatabase.app/.settings/rules.json"

def amend(config):
    msg = config["rules"]["messages"]["$from"]["$to"]["$id"]
    existing = msg[".write"]
    delete = "(auth != null && auth.uid === $from && data.exists() && !newData.exists())"
    edit = "auth != null && auth.uid === $from && data.exists() && newData.isString() && newData.val().length > 0 && newData.val().length <= 4000"
    if msg["body"].get(".write") not in (None,edit):
        raise ValueError("Unexpected body rule")
    if "auth.uid === $from" not in existing or "!data.exists()" not in existing:
        raise ValueError("Unexpected message rule")
    if not existing.endswith(delete):
        msg[".write"] = "(" + existing + ") || " + delete
    msg["body"][".write"] = edit
    return config

def main():
    token = subprocess.check_output(["gcloud", "auth", "print-access-token"], text=True).strip()
    def request(body=None):
        req = urllib.request.Request(URL, data=body, method="GET" if body is None else "PUT",
            headers={"Authorization": "Bearer " + token, "Content-Type": "application/json"})
        with urllib.request.urlopen(req,timeout=30) as response:
            return response.read()
    old = request()
    updated = amend(json.loads(old))
    if updated != json.loads(old):
        backup = Path.home() / datetime.now().strftime("ryadom-rules-%Y%m%d-%H%M%S.json")
        backup.write_bytes(old)
        if json.loads(request()) != json.loads(old):
            raise RuntimeError("Rules changed, retry")
        request(json.dumps(updated).encode())
    if json.loads(request()) != updated:
        raise RuntimeError("Check Firebase rules")
    print("Ryadom message rules OK")

if __name__ == "__main__":
    main()
