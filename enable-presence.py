"""Grant signed-in Ryadom users access to two presence fields only."""
import json
import subprocess
import urllib.request
from pathlib import Path
from datetime import datetime

URL = "https://ryadom-6340a-default-rtdb.europe-west1.firebasedatabase.app/.settings/rules.json"

def amend(config):
    status = config["rules"]["status"]["$uid"]
    for field in ("active", "at"):
        if ".validate" not in status[field] or status[field].get(".read") not in (None, "auth != null"):
            raise ValueError("Unexpected status rule")
        status[field][".read"] = "auth != null"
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
    print("Ryadom presence OK")

if __name__ == "__main__":
    main()
