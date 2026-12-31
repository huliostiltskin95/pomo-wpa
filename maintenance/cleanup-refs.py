#!/usr/bin/env python3
"""One-shot repository cleanup, only for the approved immutable allowlist."""
import hashlib
import json
import os
import pathlib
import re
import subprocess
import sys

ROOT=pathlib.Path(__file__).resolve().parent
MANIFEST=ROOT/"ref-cleanup-2026-12-31.json"
plan=json.loads(MANIFEST.read_text())
repo=plan["repository"]
result_file=pathlib.Path("cleanup-results.json")
mode=sys.argv[1]
assert mode in ("--dry-run","--apply")
assert os.environ["GITHUB_REPOSITORY"]==repo
assert os.environ["GITHUB_REF"]=="refs/heads/"+plan["maintenanceBranch"]
assert os.environ["GITHUB_EVENT_NAME"]=="push"
digest=hashlib.sha256(MANIFEST.read_bytes()).hexdigest()
candidates=plan["candidates"]
protected=set(plan["protectedBranches"])|{"main",plan["maintenanceBranch"]}
assert len(candidates)==57 and len({c["branch"] for c in candidates})==57
assert all(c["branch"] not in protected and re.fullmatch(r"[a-zA-Z0-9._/-]+",c["branch"]) and re.fullmatch(r"[a-f0-9]{40}",c["sha"]) for c in candidates)
assert all(c["anchor"] in ("main","tag") for c in candidates)

def command(*args, missing=False):
    p=subprocess.run(args,text=True,capture_output=True)
    if p.returncode:
        if missing and "HTTP 404" in p.stderr:
            return None
        raise RuntimeError(f"{args[0]} {args[1]} failed: {p.stderr.strip()[:500]}")
    return p.stdout.strip()

def api(path, *args, missing=False):
    text=command("gh","api",*args,"repos/"+repo+("/"+path if path else ""),missing=missing)
    return json.loads(text) if text else None

def git(*args):
    return command("git",*args)

def ref(branch):
    return api("git/ref/heads/"+branch,missing=True)

def current_main():
    main=ref("main")
    assert main and main["object"]["sha"]==plan["expectedMain"],"Main changed; stop"
    return main["object"]["sha"]

def current_tag(tag):
    target=api("git/ref/tags/"+tag)["object"]
    # Support both lightweight and annotated tags; never edit a tag.
    seen=set()
    while target["type"]=="tag":
        assert target["sha"] not in seen;seen.add(target["sha"])
        assert len(seen)<10
        target=api("git/tags/"+target["sha"])["object"]
    assert target["type"]=="commit"
    return target["sha"]

def open_pr_refs():
    pages=api("pulls?state=open&per_page=100","--paginate","--slurp")
    assert isinstance(pages,list)
    refs=set()
    for page in pages:
        for pr in page if isinstance(page,list) else [page]:
            for side in ("base","head"):
                if (pr[side].get("repo") or {}).get("full_name")==repo:
                    refs.add(pr[side]["ref"])
    return refs

def check_release():
    release=api("releases/latest")
    assert release["tag_name"]==plan["releaseVersion"]
    assert release["draft"] is False and release["prerelease"] is False
    assert release["target_commitish"]==plan["releaseCommit"]
    assert current_tag(plan["releaseVersion"])==plan["releaseCommit"]
    assert {a["name"] for a in release["assets"]}=={"main.js","manifest.json","styles.css"}
    assert all(a["state"]=="uploaded" and a["size"]>0 and a["digest"].startswith("sha256:") for a in release["assets"])
    assert api("")["default_branch"]=="main"
    return current_main()

def verify(c,open_refs):
    branch=c["branch"];sha=c["sha"]
    assert branch not in protected and branch not in open_refs,f"Protected or PR reference: {branch}"
    if c["anchor"]=="main":
        main=current_main()
        git("merge-base","--is-ancestor",sha,main)
    else:
        assert current_tag(c["tag"])==sha,f"Tag changed: {c['tag']}"
    remote=ref(branch)
    assert remote and remote["object"]["sha"]==sha,f"Branch changed/missing: {branch}"
    return sha

def write(state):
    result_file.write_text(json.dumps(state,indent=2)+"\n")

def preflight():
    check_release()
    current_prs=open_pr_refs()
    for c in candidates:
        verify(c,current_prs)
        print("PRECHECK",c["branch"],c["sha"],flush=True)
    return {"manifestSha256":digest,"main":plan["expectedMain"],"release":plan["releaseCommit"],"preflight":True,"candidates":len(candidates),"deleted":[],"status":"dry-run verified"}

if mode=="--dry-run":
    state=preflight();write(state);print("Dry-run successful: 57 refs; no mutation.")
else:
    prior=json.loads(result_file.read_text())
    assert prior["preflight"] is True and prior["manifestSha256"]==digest and prior["candidates"]==57 and not prior["deleted"]
    state=preflight();state["status"]="applying";write(state)
    try:
        for c in candidates:
            # Recheck anchor and every open PR immediately before reading the exact branch SHA and deleting the ref.
            verify(c,open_pr_refs())
            branch=c["branch"]
            command("gh","api","--method","DELETE","repos/"+repo+"/git/refs/heads/"+branch)
            assert ref(branch) is None,f"Deletion not confirmed: {branch}"
            state["deleted"].append({"branch":branch,"sha":c["sha"]});write(state)
            print("DELETED",branch,c["sha"],flush=True)
        check_release()
        state["status"]="complete";write(state)
    except BaseException as e:
        state["status"]="stopped";state["error"]=str(e);write(state);raise
