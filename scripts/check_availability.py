"""Personal, authorized wishlist availability check."""
import json, os, re, sys, time
from datetime import datetime, timezone, timedelta
from email.utils import parsedate_to_datetime
from pathlib import Path
from urllib.parse import urlencode

STORES = {"cittafiera": "795", "udineCentro": "424"}
ENDPOINT = "https://www.lafeltrinelli.it/prenota-e-ritira/GetShops"
STATE = Path("availability.json")
CATALOG = Path("catalogo.json")

# Explicit allowlists: never log cookies, auth, tokens or complete response bodies.
REQUEST_LOG_HEADERS = {"accept","accept-language","accept-encoding","user-agent",
                       "sec-fetch-dest","sec-fetch-mode","sec-fetch-site","sec-fetch-user",
                       "sec-ch-ua","sec-ch-ua-mobile","sec-ch-ua-platform"}
RESPONSE_LOG_HEADERS = {"date","server","content-type","content-length","retry-after",
                        "x-request-id","x-correlation-id","request-context","cf-ray",
                        "x-akamai-request-id","akamai-request-id","x-cache","via",
                        "x-reference-id","x-amz-cf-id","x-azure-ref","x-served-by"}

def selected_headers(headers, allowed):
    return {name.lower():str(value)[:300] for name,value in headers.items()
            if name.lower() in allowed}

def diagnostic(event, **details):
    # JSON escapes line breaks in untrusted response headers.
    print(json.dumps({"timestampUtc":stamp(),"event":event,**details},
                     ensure_ascii=False,sort_keys=True),flush=True)

def log_response(response, elapsed_ms):
    diagnostic("response", method=response.request.method, url=response.url,
               status=response.status, reason=response.status_text, elapsedMs=elapsed_ms)
    try:
        diagnostic("request_headers", headers=selected_headers(response.request.all_headers(),REQUEST_LOG_HEADERS))
        diagnostic("response_headers", headers=selected_headers(response.all_headers(),RESPONSE_LOG_HEADERS))
        if response.status >= 400 and "text/html" in response.headers.get("content-type","").lower():
            try:
                # A CDN error page may include an incident/reference ID. Don't log the page itself.
                match=re.search(r"Reference\s*#\s*([A-Za-z0-9._-]{1,100})",response.text(),re.IGNORECASE)
                if match: diagnostic("error_reference", reference=match.group(1))
            except Exception:
                diagnostic("error_reference_unavailable")
    except Exception as exc:
        diagnostic("header_diagnostics_unavailable", errorType=type(exc).__name__)


def now(): return datetime.now(timezone.utc)
def stamp(t=None): return (t or now()).isoformat()
def parse_time(value):
    try:
        d = datetime.fromisoformat(value.replace("Z", "+00:00"))
        if d.tzinfo: return d
    except (ValueError, AttributeError, TypeError): pass
    return datetime.min.replace(tzinfo=timezone.utc)

def valid_ean(code):
    return (isinstance(code, str) and re.fullmatch(r"[0-9]{13}", code)
            and sum(int(c)*(1 if i%2==0 else 3) for i,c in enumerate(code))%10==0)

def parse_result(payload):
    if not isinstance(payload,dict) or not isinstance(payload.get("Result"),list):
        raise ValueError("Invalid Result[]")
    found = {key: False for key in STORES}
    for row in payload["Result"]:
        shop = row["Shop"]
        sid = str(shop["Store"]["Id"])
        available = shop["DisplayStyle"]["IsAvailable"]
        if not isinstance(available,bool) or not isinstance(shop["Quantity"],str):
            raise ValueError("Invalid Shop fields")
        for key,target in STORES.items():
            if sid==target: found[key] = found[key] or available
    return found

def empty_state():
    return {"schemaVersion":1,"source":"verified","albums":{},
            "attempts":[],"lastAttempt":{},"cooldownUntil":None}

def save(state):
    tmp=STATE.with_suffix(".tmp")
    tmp.write_text(json.dumps(state,ensure_ascii=False,indent=2,sort_keys=True)+"\n",encoding="utf-8")
    tmp.replace(STATE)

def choose(catalog,state,t):
    codes=sorted({a["ean"] for a in catalog["albums"] if a.get("status")=="wanted" and valid_ean(a.get("ean"))})
    state["attempts"]=[x for x in state["attempts"] if parse_time(x)>t-timedelta(hours=1)]
    if parse_time(state.get("cooldownUntil"))>t: return []
    codes.sort(key=lambda code:(parse_time(state["lastAttempt"].get(code)),code))
    return codes

def cooldown(response):
    until=now()+timedelta(hours=24)
    retry=response.headers.get("retry-after","")
    if retry.isdigit(): return stamp(max(until,now()+timedelta(seconds=int(retry))))
    try: return stamp(max(until,parsedate_to_datetime(retry)))
    except (ValueError,TypeError): return stamp(until)

def check():
    from playwright.sync_api import sync_playwright
    state=json.loads(STATE.read_text(encoding="utf-8"))
    if state.get("schemaVersion")!=1 or state.get("source")!="verified":
        raise ValueError("Invalid state; no requests sent")
    catalog=json.loads(CATALOG.read_text(encoding="utf-8"))
    codes=choose(catalog,state,now())
    if not codes:
        diagnostic("no_request", cooldownUntil=state.get("cooldownUntil"), attemptsLastHour=len(state["attempts"]))
        save(state)
        return
    diagnostic("batch", items=len(codes))
    with sync_playwright() as pw:
        browser=pw.chromium.launch(headless=True)
        diagnostic("browser", chromiumVersion=browser.version, runnerOS=os.environ.get("RUNNER_OS"), githubRunId=os.environ.get("GITHUB_RUN_ID"))
        try:
            for index,code in enumerate(codes):
                if index: time.sleep(10)
                t=stamp()
                state["attempts"].append(t)
                state["lastAttempt"][code]=t
                save(state)
                url=ENDPOINT+"?"+urlencode({"ean":code,"lat":"46.0652851","lng":"13.2373414","radius":"0"})
                context=browser.new_context()
                try:
                    page=context.new_page()
                    sent=False
                    def single_navigation(route):
                        nonlocal sent
                        if not sent and route.request.is_navigation_request() and route.request.url==url:
                            sent=True
                            route.continue_()
                        else: route.abort()
                    page.route("**/*",single_navigation)
                    diagnostic("request", method="GET", url=url, ean=code, item=index+1, total=len(codes), attemptsLastHour=len(state["attempts"]))
                    started=time.monotonic()
                    response=page.goto(url,wait_until="domcontentloaded",timeout=20000)
                    if response is None: raise ValueError("No HTTP response")
                    log_response(response,round((time.monotonic()-started)*1000))
                    print(f"{code}: HTTP {response.status}",flush=True)
                    if response.status!=200:
                        state["cooldownUntil"]=cooldown(response) if response.status in (403,429,503) else stamp(now()+timedelta(hours=1))
                        diagnostic("stop", reason="HTTP error", status=response.status, cooldownUntil=state["cooldownUntil"])
                        state["albums"].pop(code,None)
                        raise SystemExit(1)
                    shops=parse_result(response.json())
                    state["albums"][code]={"checkedAt":stamp(),"stores":shops}
                    print(f"{code}: {shops}")
                except Exception as exc:
                    diagnostic("stop", reason="navigation/validation failed", errorType=type(exc).__name__, ean=code, url=url)
                    state["albums"].pop(code,None)
                    state["cooldownUntil"]=stamp(now()+timedelta(hours=1))
                    raise SystemExit(1)
                finally:
                    context.close()
                    save(state)
        finally: browser.close()

def self_test():
    assert valid_ean("0889854156916") and valid_ean("0825646912223")
    assert not valid_ean("0889854156910")
    shop=lambda id,yes: {"Shop":{"Store":{"Id":id},"Quantity":"LOW","DisplayStyle":{"IsAvailable":yes}}}
    assert parse_result({"Result":[shop("795",True)]})=={"cittafiera":True,"udineCentro":False}
    assert parse_result({"Result":[shop("424",True),shop("795",False)]})=={"cittafiera":False,"udineCentro":True}
    assert parse_result({"Result":[]})=={"cittafiera":False,"udineCentro":False}
    t=now()
    sample={"albums":[{"status":"wanted","ean":"0889854156916"},{"status":"wanted","ean":"0825646912223"}]}
    state=empty_state()
    assert len(choose(sample,state,t))==2
    state["attempts"]=[stamp(t)]
    assert len(choose(sample,state,t))==2
    state["attempts"]=[stamp(t),stamp(t)]
    assert len(choose(sample,state,t))==2
    state["attempts"]=[]
    state["cooldownUntil"]=stamp(t+timedelta(hours=24))
    assert not choose(sample,state,t)
    assert selected_headers({"Cookie":"secret","Authorization":"secret","User-Agent":"test"},REQUEST_LOG_HEADERS)=={"user-agent":"test"}
    assert selected_headers({"Set-Cookie":"secret","X-Request-Id":"abc"},RESPONSE_LOG_HEADERS)=={"x-request-id":"abc"}
    catalog=json.loads(CATALOG.read_text(encoding="utf-8"))
    wanted=[a for a in catalog["albums"] if a.get("status")=="wanted"]
    expected={a["ean"] for a in wanted if valid_ean(a.get("ean"))}
    assert set(choose(catalog,empty_state(),t))==expected
    print(f"Fixture tests passed; {len(expected)} eligible wishlist EANs (no network requests).")

if __name__=="__main__":
    self_test() if "--self-test" in sys.argv else check()
