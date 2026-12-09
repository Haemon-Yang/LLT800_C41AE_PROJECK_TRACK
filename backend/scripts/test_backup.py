import base64
import hashlib
import json
from pathlib import Path
from urllib.parse import parse_qs, urlparse

import pytest

import backup

URL = "https://example.supabase.co"
KEY = "sb_secret_TESTKEY_NOT_REAL"


def make_http(data: dict[str, list[dict]], fail_table: str | None = None):
    calls = []

    def http_get(url, headers):
        calls.append((url, headers))
        u = urlparse(url)
        table = u.path.rsplit("/", 1)[-1]
        q = parse_qs(u.query)
        if table == fail_table:
            return 500, json.dumps({"message": "boom"}).encode()
        rows = data.get(table, [])
        off, lim = int(q["offset"][0]), int(q["limit"][0])
        return 200, json.dumps(rows[off : off + lim]).encode()

    http_get.calls = calls
    return http_get


def sample():
    return {
        "profiles": [{"id": "u1", "email": "a@x.com", "display_name": "甲"}],
        "events": [{"id": "e1", "what": "秘密內容 SECRET_TEXT", "user_id": "u1"}],
    }


def test_writes_files_and_manifest(tmp_path: Path):
    m = backup.run_backup(URL, KEY, tmp_path, make_http(sample()), log=lambda s: None)
    assert m["tables"]["profiles"]["rows"] == 1
    assert m["tables"]["events"]["rows"] == 1
    assert m["tables"]["audit_log"]["rows"] == 0
    for table, _ in backup.TABLES:
        assert (tmp_path / f"{table}.json").exists()
    on_disk = json.loads((tmp_path / "manifest.json").read_text(encoding="utf-8"))
    digest = hashlib.sha256((tmp_path / "events.json").read_bytes()).hexdigest()
    assert on_disk["tables"]["events"]["sha256"] == digest
    # 中文不被跳脫
    assert "甲" in (tmp_path / "profiles.json").read_text(encoding="utf-8")


def test_paginates(tmp_path: Path, monkeypatch):
    monkeypatch.setattr(backup, "PAGE_SIZE", 2)
    data = sample()
    data["events"] = [{"id": f"e{i}"} for i in range(5)]
    m = backup.run_backup(URL, KEY, tmp_path, make_http(data), log=lambda s: None)
    assert m["tables"]["events"]["rows"] == 5
    assert len(json.loads((tmp_path / "events.json").read_text(encoding="utf-8"))) == 5


def test_log_has_no_row_content(tmp_path: Path, capsys):
    backup.run_backup(URL, KEY, tmp_path, make_http(sample()))
    out = capsys.readouterr()
    assert "SECRET_TEXT" not in out.out + out.err
    assert "a@x.com" not in out.out + out.err
    assert KEY not in out.out + out.err


def test_failure_writes_nothing_and_hides_key(tmp_path: Path):
    out_dir = tmp_path / "out"
    with pytest.raises(backup.BackupError) as e:
        backup.run_backup(URL, KEY, out_dir, make_http(sample(), fail_table="events"), log=lambda s: None)
    assert KEY not in str(e.value)
    assert "events" in str(e.value)
    assert not out_dir.exists()


def test_empty_profiles_is_rejected(tmp_path: Path):
    out_dir = tmp_path / "out"
    with pytest.raises(backup.BackupError):
        backup.run_backup(URL, KEY, out_dir, make_http({}), log=lambda s: None)
    assert not out_dir.exists()


def test_rejects_publishable_key():
    with pytest.raises(backup.BackupError):
        backup.check_key("sb_publishable_abc")


def test_rejects_empty_key():
    with pytest.raises(backup.BackupError):
        backup.check_key("")


def _jwt(role: str) -> str:
    def b64(d):
        return base64.urlsafe_b64encode(json.dumps(d).encode()).decode().rstrip("=")

    return f"{b64({'alg': 'HS256'})}.{b64({'role': role})}.sig"


def test_legacy_jwt_role_checked():
    backup.check_key(_jwt("service_role"))
    with pytest.raises(backup.BackupError):
        backup.check_key(_jwt("anon"))


def test_requires_https(tmp_path: Path):
    with pytest.raises(backup.BackupError):
        backup.run_backup("http://example.com", KEY, tmp_path, make_http(sample()), log=lambda s: None)


def test_sends_key_in_headers_only():
    http = make_http(sample())
    backup.fetch_table(URL, KEY, "profiles", "id", http)
    url, headers = http.calls[0]
    assert KEY not in url
    assert headers["apikey"] == KEY
