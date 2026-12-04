"""
Builds the offline databases used by DictSquared (pipeline shared with Below Dict 2.0) from the same open data Jisho.org uses:

  JMdict (EDRDG)          -> words            (dict.db: entry, term, gloss, tag)
  JmdictFurigana          -> furigana splits  (dict.db, inside entry json)
  JLPT lists (J. Waller)  -> #jlpt-nX tags    (dict.db)
  Tatoeba / Tanaka corpus -> example sentences (dict.db: sentence, sent_fts, sent_word)
  KANJIDIC2 + kanji-data  -> kanji info       (dict.db: kanji)
  RADKFILEX / KRADFILE    -> search by parts  (dict.db: radical)
  JMnedict                -> names            (names.db)

Usage:  python -X utf8 tools/build_db.py <raw_dir> <out_dir>
Only the Python standard library is used.
"""
import bz2, csv, gzip, json, math, os, re, sqlite3, struct, sys, time
import xml.etree.ElementTree as ET

RAW = sys.argv[1] if len(sys.argv) > 1 else "_data/raw"
OUT = sys.argv[2] if len(sys.argv) > 2 else "_data/out"
os.makedirs(OUT, exist_ok=True)
T0 = time.time()


def log(*a):
    print(f"[{time.time() - T0:7.1f}s]", *a, flush=True)


def kata_to_hira(s):
    return "".join(chr(ord(c) - 0x60) if "ァ" <= c <= "ヶ" else c for c in s)


# ----------------------------------------------------------------------------------------------
# Entity-preserving XML loading (keep JMdict's short tag codes like "v1", "n", "uk")
# ----------------------------------------------------------------------------------------------
STD_ENT = {"amp", "lt", "gt", "quot", "apos"}


def load_edrdg_xml(path):
    with gzip.open(path, "rt", encoding="utf-8") as f:
        text = f.read()
    ents = dict(re.findall(r'<!ENTITY\s+([\w\-\.]+)\s+"([^"]*)"\s*>', text))
    # drop the DOCTYPE block, then turn &code; into the literal code
    start = text.find("<!DOCTYPE")
    end = text.find("]>", start)
    body = text[:start] + text[end + 2:]
    body = re.sub(r"&([\w\-\.]+);", lambda m: m.group(0) if m.group(1) in STD_ENT else m.group(1), body)
    return ET.fromstring(body), ents


PRI_SCORE = {"news1": 30, "ichi1": 32, "spec1": 36, "gai1": 40, "spec2": 50, "news2": 55, "ichi2": 56, "gai2": 60}
COMMON_PRI = {"news1", "ichi1", "spec1", "spec2", "gai1"}


def pri_rank(pris):
    """Lower = more common. Mirrors how Jisho floats frequent words to the top."""
    best = 999
    for p in pris:
        if p.startswith("nf"):
            try:
                best = min(best, int(p[2:]))
            except ValueError:
                pass
        elif p in PRI_SCORE:
            best = min(best, PRI_SCORE[p])
    return best


def is_common(pris):
    return any(p in COMMON_PRI for p in pris)


# ----------------------------------------------------------------------------------------------
db_path = os.path.join(OUT, "dict.db")
if os.path.exists(db_path):
    os.remove(db_path)
db = sqlite3.connect(db_path)
db.executescript("""
PRAGMA journal_mode=OFF; PRAGMA synchronous=OFF; PRAGMA page_size=4096;
CREATE TABLE meta(k TEXT PRIMARY KEY, v TEXT);
CREATE TABLE tag(code TEXT PRIMARY KEY, descr TEXT);
CREATE TABLE entry(id INTEGER PRIMARY KEY, common INTEGER, jlpt INTEGER, rank INTEGER, tags TEXT, json TEXT);
CREATE TABLE term(t TEXT, n TEXT, e INTEGER, kind INTEGER, idx INTEGER, rank INTEGER, common INTEGER);
CREATE VIRTUAL TABLE gloss USING fts4(g, e, s, notindexed=e, notindexed=s, tokenize=porter);
CREATE TABLE kanji(c TEXT PRIMARY KEY, strokes INTEGER, grade INTEGER, jlpt INTEGER, freq INTEGER, wk INTEGER,
                   rad INTEGER, parts TEXT, json TEXT);
CREATE TABLE radical(r TEXT PRIMARY KEY, disp TEXT, strokes INTEGER, kanji TEXT);
CREATE TABLE sentence(id INTEGER PRIMARY KEY, jp TEXT, en TEXT);
CREATE VIRTUAL TABLE sent_fts USING fts4(en, tokenize=porter);
CREATE TABLE sent_word(e INTEGER, s INTEGER, form TEXT, good INTEGER);
""")

# ----------------------------------------------------------------------------------------------
# Furigana
# ----------------------------------------------------------------------------------------------
log("furigana")
FURI = {}
with open(os.path.join(RAW, "JmdictFurigana.json"), encoding="utf-8-sig") as f:
    for it in json.load(f):
        segs = [[x["ruby"], x.get("rt", "")] for x in it["furigana"]]
        FURI[(it["text"], it["reading"])] = segs

# ----------------------------------------------------------------------------------------------
# JMdict
# ----------------------------------------------------------------------------------------------
log("JMdict parse")
root, ents = load_edrdg_xml(os.path.join(RAW, "JMdict_e.gz"))
db.executemany("INSERT OR REPLACE INTO tag VALUES(?,?)", ents.items())

entries = {}          # id -> dict
by_keb = {}           # kanji text -> [ids]
by_reb = {}           # reading -> [ids]
term_rows = []
gloss_rows = []

for e in root.iter("entry"):
    eid = int(e.findtext("ent_seq"))
    K, R, S = [], [], []
    pris_all = []
    for k in e.findall("k_ele"):
        pr = [p.text for p in k.findall("ke_pri")]
        pris_all += pr
        K.append({"t": k.findtext("keb"), "i": [x.text for x in k.findall("ke_inf")], "c": int(is_common(pr)), "rk": pri_rank(pr)})
    for r in e.findall("r_ele"):
        pr = [p.text for p in r.findall("re_pri")]
        pris_all += pr
        R.append({"t": r.findtext("reb"), "i": [x.text for x in r.findall("re_inf")], "c": int(is_common(pr)), "rk": pri_rank(pr),
                  "rs": [x.text for x in r.findall("re_restr")], "nk": int(r.find("re_nokanji") is not None)})
    last_pos = []
    for s in e.findall("sense"):
        pos = [x.text for x in s.findall("pos")]
        if pos:
            last_pos = pos
        else:
            pos = last_pos
        sd = {"p": pos, "g": [g.text for g in s.findall("gloss") if g.text]}
        for key, tagname in (("m", "misc"), ("f", "field"), ("d", "dial"), ("i", "s_inf"), ("x", "xref"), ("a", "ant"),
                             ("sk", "stagk"), ("sr", "stagr")):
            v = [x.text for x in s.findall(tagname) if x.text]
            if v:
                sd[key] = v
        ls = []
        for l in s.findall("lsource"):
            lang = l.get("{http://www.w3.org/XML/1998/namespace}lang", "eng")
            ls.append([lang, l.text or "", l.get("ls_wasei") == "y"])
        if ls:
            sd["l"] = ls
        gt = [g.get("g_type") for g in s.findall("gloss") if g.get("g_type")]
        if gt:
            sd["gt"] = gt
        S.append(sd)
    common = int(is_common(pris_all))
    rank = pri_rank(pris_all)
    ent = {"id": eid, "K": K, "R": R, "S": S, "common": common, "rank": rank, "jlpt": 0}
    entries[eid] = ent
    for k in K:
        by_keb.setdefault(k["t"], []).append(eid)
    for r in R:
        by_reb.setdefault(r["t"], []).append(eid)
del root
log("entries", len(entries))

# JLPT (Jonathan Waller lists, the source of Jisho's JLPT tags)
log("JLPT")
for lvl in (5, 4, 3, 2, 1):
    with open(os.path.join(RAW, f"jlpt_n{lvl}.csv"), encoding="utf-8") as f:
        for row in csv.DictReader(f):
            expr = (row.get("expression") or "").strip()
            rd = (row.get("reading") or "").strip()
            cands = [i for i in by_keb.get(expr, []) if any(r["t"] == rd for r in entries[i]["R"])] or \
                    by_keb.get(expr, []) or by_reb.get(expr, [])
            if not cands:
                continue
            best = min(cands, key=lambda i: entries[i]["rank"])
            if entries[best]["jlpt"] == 0 or entries[best]["jlpt"] < lvl:
                entries[best]["jlpt"] = lvl

log("write entries")
entry_rows = []
for eid, ent in entries.items():
    tags = set()
    for s in ent["S"]:
        for key in ("p", "m", "f", "d"):
            tags.update(s.get(key, []))
    if ent["common"]:
        tags.add("common")
    if ent["jlpt"]:
        tags.add(f"jlpt-n{ent['jlpt']}")
    # furigana per (kanji, reading) pair
    fu = {}
    for k in ent["K"]:
        for r in ent["R"]:
            if r["nk"] or (r["rs"] and k["t"] not in r["rs"]):
                continue
            seg = FURI.get((k["t"], r["t"]))
            if seg:
                fu[k["t"] + "|" + r["t"]] = seg
    js = {"K": [[k["t"], k["i"], k["c"]] for k in ent["K"]],
          "R": [[r["t"], r["i"], r["c"], r["rs"], r["nk"]] for r in ent["R"]],
          "S": ent["S"]}
    if fu:
        js["F"] = fu
    entry_rows.append((eid, ent["common"], ent["jlpt"], ent["rank"], " " + " ".join(sorted(tags)) + " ",
                       json.dumps(js, ensure_ascii=False, separators=(",", ":"))))
    for i, k in enumerate(ent["K"]):
        term_rows.append((k["t"], kata_to_hira(k["t"]), eid, 0, i, k["rk"], k["c"]))
    for i, r in enumerate(ent["R"]):
        term_rows.append((r["t"], kata_to_hira(r["t"]), eid, 1, i, r["rk"], r["c"]))
    for si, s in enumerate(ent["S"]):
        if s["g"]:
            gloss_rows.append(("; ".join(s["g"]), eid, si))
db.executemany("INSERT INTO entry VALUES(?,?,?,?,?,?)", entry_rows)
db.executemany("INSERT INTO term VALUES(?,?,?,?,?,?,?)", term_rows)
db.executemany("INSERT INTO gloss(g,e,s) VALUES(?,?,?)", gloss_rows)
db.execute("CREATE INDEX term_t ON term(t)")
db.execute("CREATE INDEX term_n ON term(n)")
db.commit()
log("terms", len(term_rows), "gloss rows", len(gloss_rows))

# ----------------------------------------------------------------------------------------------
# Sentences (Tatoeba, with Tanaka-corpus word indices like Jisho)
# ----------------------------------------------------------------------------------------------
log("sentences")


def read_tsv_bz2(name):
    with bz2.open(os.path.join(RAW, name), "rt", encoding="utf-8") as f:
        for line in f:
            yield line.rstrip("\n").split("\t")


jpn = {int(r[0]): r[2] for r in read_tsv_bz2("jpn_sentences.tsv.bz2") if len(r) >= 3}
log("jpn sentences", len(jpn))
links = {}
for r in read_tsv_bz2("jpn-eng_links.tsv.bz2"):
    if len(r) >= 2:
        links.setdefault(int(r[0]), []).append(int(r[1]))
need_eng = {x for v in links.values() for x in v}
eng = {}
for r in read_tsv_bz2("eng_sentences.tsv.bz2"):
    if len(r) >= 3:
        i = int(r[0])
        if i in need_eng:
            eng[i] = r[2]
log("eng needed", len(eng))

indices = {}
with open(os.path.join(RAW, "jpn_indices.csv"), encoding="utf-8") as f:
    for line in f:
        p = line.rstrip("\n").split("\t")
        if len(p) >= 3:
            indices[int(p[0])] = (int(p[1]), p[2])

sent_rows = []
for sid, jp in jpn.items():
    en = None
    if sid in indices and indices[sid][0] in eng:
        en = eng[indices[sid][0]]
    elif sid in links:
        for x in links[sid]:
            if x in eng:
                en = eng[x]
                break
    if en:
        sent_rows.append((sid, jp, en))
db.executemany("INSERT INTO sentence VALUES(?,?,?)", sent_rows)
db.executemany("INSERT INTO sent_fts(docid,en) VALUES(?,?)", [(s, e) for s, _, e in sent_rows])
have_sent = {s for s, _, _ in sent_rows}
log("sentences kept", len(sent_rows))

TOK = re.compile(r"^(?P<head>[^(\[{~|]+?)(?:\|\d+)?(?:\((?P<read>[^)#][^)]*)\))?(?:\(#(?P<seq>\d+)\))?(?:\[(?P<sense>\d+)\])?(?:\{(?P<form>[^}]+)\})?(?P<good>~)?$")
sw_rows = []
for sid, (_, bline) in indices.items():
    if sid not in have_sent:
        continue
    for tok in bline.split(" "):
        if not tok:
            continue
        m = TOK.match(tok)
        if not m:
            continue
        head, rd, seq = m.group("head"), m.group("read"), m.group("seq")
        eid = None
        if seq and int(seq) in entries:
            eid = int(seq)
        else:
            cands = by_keb.get(head, [])
            if rd:
                cands = [i for i in cands if any(r["t"] == rd for r in entries[i]["R"])] or cands
            if not cands:
                cands = by_reb.get(head, [])
            if cands:
                eid = min(cands, key=lambda i: entries[i]["rank"])
        if eid:
            sw_rows.append((eid, sid, m.group("form") or head, 1 if m.group("good") else 0))
db.executemany("INSERT INTO sent_word VALUES(?,?,?,?)", sw_rows)
db.execute("CREATE INDEX sent_word_e ON sent_word(e)")
db.commit()
log("sentence-word links", len(sw_rows))
del jpn, eng, links, indices

# ----------------------------------------------------------------------------------------------
# Kanji
# ----------------------------------------------------------------------------------------------
log("kanji")
kroot, _ = load_edrdg_xml(os.path.join(RAW, "kanjidic2.xml.gz"))
with open(os.path.join(RAW, "kanji-data.json"), encoding="utf-8") as f:
    kextra = json.load(f)
krad = {}
with open(os.path.join(RAW, "krad", "kradfile"), "rb") as f:
    txt = f.read().decode("euc_jp", errors="ignore")
with open(os.path.join(RAW, "krad", "kradfile2"), "rb") as f:
    txt += "\n" + f.read().decode("euc_jp", errors="ignore")
for line in txt.splitlines():
    if line.startswith("#") or ":" not in line:
        continue
    k, parts = line.split(":", 1)
    krad[k.strip()] = "".join(parts.split())

krows = []
for c in kroot.iter("character"):
    lit = c.findtext("literal")
    misc = c.find("misc")
    strokes = int(misc.findtext("stroke_count") or 0)
    grade = int(misc.findtext("grade") or 0)
    freq = int(misc.findtext("freq") or 0)
    rad = 0
    for rv in c.iter("rad_value"):
        if rv.get("rad_type") == "classical":
            rad = int(rv.text)
    on, kun, mean, nanori = [], [], [], []
    for rm in c.iter("rmgroup"):
        for r in rm.findall("reading"):
            if r.get("r_type") == "ja_on":
                on.append(r.text)
            elif r.get("r_type") == "ja_kun":
                kun.append(r.text)
        for m in rm.findall("meaning"):
            if m.get("m_lang") is None:
                mean.append(m.text)
    for n in c.iter("nanori"):
        nanori.append(n.text)
    ex = kextra.get(lit, {})
    jlpt = ex.get("jlpt_new") or 0
    wk = ex.get("wk_level") or 0
    variants = [v.text for v in misc.findall("variant") if v.get("var_type") == "ucs"]
    js = {"on": on, "kun": kun, "m": mean, "na": nanori}
    if variants:
        js["v"] = variants
    krows.append((lit, strokes, grade, jlpt, freq, wk, rad, krad.get(lit, ""), json.dumps(js, ensure_ascii=False, separators=(",", ":"))))
db.executemany("INSERT OR REPLACE INTO kanji VALUES(?,?,?,?,?,?,?,?,?)", krows)
log("kanji rows", len(krows))
kanji_strokes = {r[0]: r[1] for r in krows}

# radicals for "search by parts" (RADKFILEX). Some radicals are written with stand-in kanji in
# radkfile; show the real radical glyph instead (the same substitution Jisho makes).
RAD_DISPLAY = {"化": "⺅", "个": "𠆢", "并": "丷", "刈": "⺉", "込": "⻌", "尚": "⺌", "忙": "⺖", "扎": "⺘", "汁": "⺡",
               "犯": "⺨", "艾": "⺾", "邦": "⻏", "阡": "⻖", "老": "⺹", "杰": "灬", "礼": "⺭", "疔": "疒", "禹": "禸",
               "初": "⻂", "買": "⺲", "滴": "啇", "乞": "𠂉", "辶": "⻌"}
with open(os.path.join(RAW, "krad", "radkfilex"), "rb") as f:
    rtxt = f.read().decode("euc_jp", errors="ignore")
rad_rows = []
cur = None
for line in rtxt.splitlines():
    if line.startswith("#"):
        continue
    if line.startswith("$"):
        if cur:
            rad_rows.append(cur)
        p = line.split()
        cur = [p[1], RAD_DISPLAY.get(p[1], p[1]), int(p[2]), ""]
    elif cur is not None:
        cur[3] += line.strip()
if cur:
    rad_rows.append(cur)
db.executemany("INSERT OR REPLACE INTO radical VALUES(?,?,?,?)", [tuple(r) for r in rad_rows])
log("radicals", len(rad_rows))

# handwriting patterns: copied as-is next to the dictionary
import shutil
hw_src = os.path.join(RAW, "kanjicanvas")
if os.path.exists(os.path.join(hw_src, "ref-patterns.js")):
    hw_dst = os.path.join(OUT, "handwriting")
    os.makedirs(hw_dst, exist_ok=True)
    for name in ("ref-patterns.js", "LICENSE.TXT"):
        if os.path.exists(os.path.join(hw_src, name)):
            shutil.copy(os.path.join(hw_src, name), os.path.join(hw_dst, name))
    log("handwriting patterns copied")

db.execute("INSERT INTO meta VALUES('built', ?)", (time.strftime("%Y-%m-%d"),))
db.execute("INSERT INTO meta VALUES('entries', ?)", (str(len(entries)),))
db.execute("INSERT INTO meta VALUES('sentences', ?)", (str(len(sent_rows)),))
db.execute("INSERT INTO meta VALUES('kanji', ?)", (str(len(krows)),))
db.commit()
log("optimize fts")
db.execute("INSERT INTO gloss(gloss) VALUES('optimize')")
db.execute("INSERT INTO sent_fts(sent_fts) VALUES('optimize')")
db.commit()
db.execute("VACUUM")
db.close()
log("dict.db", os.path.getsize(db_path) // (1 << 20), "MB")

# ----------------------------------------------------------------------------------------------
# JMnedict -> names.db
# ----------------------------------------------------------------------------------------------
log("JMnedict")
names_path = os.path.join(OUT, "names.db")
if os.path.exists(names_path):
    os.remove(names_path)
ndb = sqlite3.connect(names_path)
ndb.executescript("""
PRAGMA journal_mode=OFF; PRAGMA synchronous=OFF;
CREATE TABLE name(id INTEGER PRIMARY KEY, json TEXT);
CREATE TABLE nterm(t TEXT, n TEXT, e INTEGER);
CREATE TABLE tag(code TEXT PRIMARY KEY, descr TEXT);
""")
nroot, nents = load_edrdg_xml(os.path.join(RAW, "JMnedict.xml.gz"))
ndb.executemany("INSERT OR REPLACE INTO tag VALUES(?,?)", nents.items())
nrows, ntrows = [], []
for e in nroot.iter("entry"):
    eid = int(e.findtext("ent_seq"))
    K = [k.findtext("keb") for k in e.findall("k_ele")]
    R = [r.findtext("reb") for r in e.findall("r_ele")]
    T, G = [], []
    for tr in e.findall("trans"):
        T += [x.text for x in tr.findall("name_type")]
        G += [x.text for x in tr.findall("trans_det") if x.text]
    nrows.append((eid, json.dumps({"K": K, "R": R, "T": sorted(set(T)), "G": G}, ensure_ascii=False, separators=(",", ":"))))
    for t in K + R:
        ntrows.append((t, kata_to_hira(t), eid))
ndb.executemany("INSERT INTO name VALUES(?,?)", nrows)
ndb.executemany("INSERT INTO nterm VALUES(?,?,?)", ntrows)
ndb.execute("CREATE INDEX nterm_t ON nterm(t)")
ndb.execute("CREATE INDEX nterm_n ON nterm(n)")
ndb.commit()
ndb.execute("VACUUM")
ndb.close()
del nroot
log("names", len(nrows), os.path.getsize(names_path) // (1 << 20), "MB")

log("done")
