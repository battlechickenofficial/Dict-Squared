# Downloads the open data sources used by tools/build_db.py into _data\raw (one time, ~110 MB).
$ErrorActionPreference = "Stop"
$raw = Join-Path (Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)) "_data\raw"
New-Item -ItemType Directory -Force $raw | Out-Null
Set-Location $raw
$files = @{
  "JMdict_e.gz"            = "http://ftp.edrdg.org/pub/Nihongo/JMdict_e.gz"
  "JMnedict.xml.gz"        = "http://ftp.edrdg.org/pub/Nihongo/JMnedict.xml.gz"
  "kanjidic2.xml.gz"       = "http://ftp.edrdg.org/pub/Nihongo/kanjidic2.xml.gz"
  "kradzip.zip"            = "http://ftp.edrdg.org/pub/Nihongo/kradzip.zip"
  "jpn_sentences.tsv.bz2"  = "https://downloads.tatoeba.org/exports/per_language/jpn/jpn_sentences.tsv.bz2"
  "eng_sentences.tsv.bz2"  = "https://downloads.tatoeba.org/exports/per_language/eng/eng_sentences.tsv.bz2"
  "jpn-eng_links.tsv.bz2"  = "https://downloads.tatoeba.org/exports/per_language/jpn/jpn-eng_links.tsv.bz2"
  "jpn_indices.tar.bz2"    = "https://downloads.tatoeba.org/exports/jpn_indices.tar.bz2"
  "kanji-data.json"        = "https://raw.githubusercontent.com/davidluzgouveia/kanji-data/master/kanji.json"
}
foreach ($n in 1..5) { $files["jlpt_n$n.csv"] = "https://raw.githubusercontent.com/jamsinclair/open-anki-jlpt-decks/main/src/n$n.csv" }
foreach ($kv in $files.GetEnumerator()) { Write-Host $kv.Key; curl.exe -sSL -o $kv.Key $kv.Value }
# latest JmdictFurigana release
$fu = (curl.exe -sSL "https://api.github.com/repos/Doublevil/JmdictFurigana/releases/latest" | ConvertFrom-Json).assets | ? { $_.name -eq "JmdictFurigana.json" }
curl.exe -sSL -o JmdictFurigana.json $fu.browser_download_url
tar -xjf jpn_indices.tar.bz2
Expand-Archive kradzip.zip -DestinationPath krad -Force
# handwriting reference patterns (KanjiCanvas, MIT) — read as data by src/main/handwriting.js
New-Item -ItemType Directory -Force kanjicanvas | Out-Null
curl.exe -sSL -o kanjicanvas/ref-patterns.js "https://raw.githubusercontent.com/asdfjkl/kanjicanvas/master/docs/resources/javascript/ref-patterns.js"
curl.exe -sSL -o kanjicanvas/LICENSE.TXT "https://raw.githubusercontent.com/asdfjkl/kanjicanvas/master/LICENSE.TXT"
Write-Host "Done: $raw"
