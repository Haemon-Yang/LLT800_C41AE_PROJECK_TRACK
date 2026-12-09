import json
from pathlib import Path

import pytest

import backup
import restore
from test_backup import KEY, URL, make_http


def make_backup(tmp_path: Path, data: dict) -> Path:
    backup.run_backup(URL, KEY, tmp_path, make_http(data), log=lambda s: None)
    return tmp_path


def test_load_backup_roundtrip(tmp_path: Path):
    d = make_backup(tmp_path, {"profiles": [{"id": "u1", "email": "a@x.com"}], "events": [{"id": "e1"}]})
    t = restore.load_backup(d)
    assert t["profiles"] == [{"id": "u1", "email": "a@x.com"}]
    assert t["audit_log"] == []


def test_load_backup_rejects_tampered_file(tmp_path: Path):
    d = make_backup(tmp_path, {"profiles": [{"id": "u1", "email": "a@x.com"}]})
    (d / "events.json").write_text('[{"id": "injected"}]', encoding="utf-8")
    with pytest.raises(restore.RestoreError, match="檢查碼"):
        restore.load_backup(d)


def test_load_backup_rejects_missing_file(tmp_path: Path):
    d = make_backup(tmp_path, {"profiles": [{"id": "u1", "email": "a@x.com"}]})
    (d / "tags.json").unlink()
    with pytest.raises(restore.RestoreError, match="tags"):
        restore.load_backup(d)


def test_load_backup_rejects_unknown_version(tmp_path: Path):
    d = make_backup(tmp_path, {"profiles": [{"id": "u1", "email": "a@x.com"}]})
    m = json.loads((d / "manifest.json").read_text(encoding="utf-8"))
    m["schema_version"] = 99
    (d / "manifest.json").write_text(json.dumps(m), encoding="utf-8")
    with pytest.raises(restore.RestoreError, match="版本"):
        restore.load_backup(d)


def test_remap_replaces_whole_string_matches_only():
    m = {"old-1": "new-1"}
    value = {
        "actor": "old-1",
        "list": ["old-1", "x"],
        "nested": {"assignee_id": "old-1", "note": "prefix old-1 suffix"},
        "n": 3,
        "old-1": "key stays",
        "none": None,
    }
    out = restore.remap(value, m)
    assert out["actor"] == "new-1"
    assert out["list"] == ["new-1", "x"]
    assert out["nested"]["assignee_id"] == "new-1"
    assert out["nested"]["note"] == "prefix old-1 suffix"
    assert out["n"] == 3 and out["none"] is None
    assert out["old-1"] == "key stays"
    assert value["actor"] == "old-1"  # 不改動原資料


def test_plan_users():
    profiles = [
        {"id": "a", "email": "keep@x.com", "removed_at": None, "display_name": "A"},
        {"id": "b", "email": "new@x.com", "removed_at": None, "display_name": "B"},
        {"id": "c", "email": "removed-c@removed.invalid", "removed_at": "2026-01-01T00:00:00+00:00", "display_name": "C"},
    ]
    p = restore.plan_users(profiles, {"keep@x.com": "target-a"})
    assert p["matched"] == {"a": "target-a"}
    assert [x["id"] for x in p["to_create"]] == ["b"]
    assert p["removed"] == ["c"]


def test_project_ref():
    assert restore.project_ref("https://abc123.supabase.co") == "abc123"
    with pytest.raises(restore.RestoreError):
        restore.project_ref("https://example.com")


def test_parse_env_file(tmp_path: Path):
    f = tmp_path / ".env.x"
    f.write_text('# c\nSUPABASE_URL="https://a.supabase.co"\nFOO=bar\nlower=ignored\n', encoding="utf-8")
    assert restore.parse_env_file(f) == {"SUPABASE_URL": "https://a.supabase.co", "FOO": "bar"}


def test_create_login_does_not_return_or_log_password(capsys):
    seen = {}

    def post(url, headers, body):
        seen["body"] = json.loads(body)
        return 200, json.dumps({"id": "11111111-1111-1111-1111-111111111111"}).encode()

    new_id = restore.create_login(URL, KEY, {"email": "a@x.com", "display_name": "A"}, post)
    assert new_id == "11111111-1111-1111-1111-111111111111"
    assert len(seen["body"]["password"]) >= 32 and seen["body"]["email_confirm"] is True
    out = capsys.readouterr()
    assert seen["body"]["password"] not in out.out + out.err


def test_create_login_failure_hides_key():
    def post(url, headers, body):
        return 422, json.dumps({"msg": "boom"}).encode()

    with pytest.raises(restore.RestoreError) as e:
        restore.create_login(URL, KEY, {"email": "a@x.com", "display_name": "A"}, post)
    assert KEY not in str(e.value)
