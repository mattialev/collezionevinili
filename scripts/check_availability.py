"""Personal, authorized metered availability check."""
import json, re, sys, time
from datetime import datetime, timezone, timedelta
from email.utils import parsedate_to_datetime
from pathlib import Path
from urllib.parse import urlencode

MAX_PER_HOUR = 2
STORES = {"cittafiera": "795", "udineCentro": "424"}
ENDPOINT = "https://www.lafeltrinelli.it/prenota-e-ritira/GetShops"
STATE = Path("availability.json")
CATALOG = Path("catalogo.json")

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
    return codes[:max(0,MAX_PER_HOUR-len(state["attempts"]))]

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
        print("No request: cooldown, hourly limit or no valid EAN.")
        save(state)
        return
    with sync_playwright() as pw:
        browser=pw.chromium.launch(headless=True)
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
                    response=page.goto(url,wait_until="domcontentloaded",timeout=20000)
                    if response is None: raise ValueError("No HTTP response")
                    print(f"{code}: HTTP {response.status}")
                    if response.status!=200:
                        state["cooldownUntil"]=cooldown(response) if response.status in (403,429,503) else stamp(now()+timedelta(hours=1))
                        state["albums"].pop(code,None)
                        raise SystemExit(1)
                    shops=parse_result(response.json())
                    state["albums"][code]={"checkedAt":stamp(),"stores":shops}
                    print(f"{code}: {shops}")
                except Exception as exc:
                    print(f"{code}: navigation/validation failed ({type(exc).__name__}); stopping")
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
    assert len(choose(sample,state,t))==1
    state["attempts"]=[stamp(t),stamp(t)]
    assert not choose(sample,state,t)
    state["attempts"]=[]
    state["cooldownUntil"]=stamp(t+timedelta(hours=24))
    assert not choose(sample,state,t)
    print("Fixture tests passed (no network requests).")

if __name__=="__main__":
    self_test() if "--self-test" in sys.argv else check()
