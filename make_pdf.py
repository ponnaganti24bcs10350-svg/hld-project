from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.units import cm
from reportlab.lib import colors
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, HRFlowable
from reportlab.lib.enums import TA_CENTER, TA_LEFT, TA_JUSTIFY

pdf_path = "/Users/ishikasharma/hld-proj1/project_report.pdf"
doc = SimpleDocTemplate(
    pdf_path, pagesize=A4,
    leftMargin=2.0*cm, rightMargin=2.0*cm,
    topMargin=2.0*cm, bottomMargin=1.8*cm
)

W = A4[0] - 4.0*cm

title_style = ParagraphStyle('title', fontSize=15, fontName='Helvetica-Bold',
    alignment=TA_CENTER, spaceAfter=3, textColor=colors.black)
sub_style = ParagraphStyle('sub', fontSize=9, fontName='Helvetica',
    alignment=TA_CENTER, spaceAfter=10, textColor=colors.HexColor('#333'))
h1 = ParagraphStyle('h1', fontSize=11, fontName='Helvetica-Bold',
    spaceBefore=9, spaceAfter=3, textColor=colors.black)
h2 = ParagraphStyle('h2', fontSize=9.5, fontName='Helvetica-BoldOblique',
    spaceBefore=5, spaceAfter=2, textColor=colors.HexColor('#111'))
body = ParagraphStyle('body', fontSize=8.5, fontName='Helvetica',
    leading=13, spaceAfter=4, textColor=colors.black, alignment=TA_JUSTIFY)
note = ParagraphStyle('note', fontSize=8, fontName='Helvetica-Oblique',
    leading=12, spaceAfter=3, textColor=colors.HexColor('#444'), alignment=TA_JUSTIFY)

def hr(): return HRFlowable(width="100%", thickness=0.5, color=colors.HexColor('#aaa'), spaceAfter=4, spaceBefore=3)
def sp(n=4): return Spacer(1, n)

def tbl(data, col_widths=None, header=True):
    t = Table(data, colWidths=col_widths or [W/len(data[0])]*len(data[0]))
    style = [
        ('FONTNAME', (0,0), (-1,-1), 'Helvetica'),
        ('FONTSIZE', (0,0), (-1,-1), 8),
        ('ROWBACKGROUNDS', (0,0), (-1,-1), [colors.white, colors.HexColor('#f7f7f7')]),
        ('GRID', (0,0), (-1,-1), 0.3, colors.HexColor('#bbb')),
        ('LEFTPADDING', (0,0), (-1,-1), 5),
        ('RIGHTPADDING', (0,0), (-1,-1), 5),
        ('TOPPADDING', (0,0), (-1,-1), 3),
        ('BOTTOMPADDING', (0,0), (-1,-1), 3),
        ('VALIGN', (0,0), (-1,-1), 'TOP'),
    ]
    if header:
        style += [
            ('BACKGROUND', (0,0), (-1,0), colors.HexColor('#222')),
            ('FONTNAME', (0,0), (-1,0), 'Helvetica-Bold'),
            ('TEXTCOLOR', (0,0), (-1,0), colors.white),
        ]
    t.setStyle(TableStyle(style))
    return t

story = []

# ── Title Block ──
story += [
    Paragraph("Search Typeahead System", title_style),
    Paragraph("HLD101 — Assignment Project Report", ParagraphStyle('sub2', fontSize=10, fontName='Helvetica-Bold', alignment=TA_CENTER, spaceAfter=3)),
    Paragraph("Ishika Sharma &nbsp;|&nbsp; GitHub: IshikaSharma04 &nbsp;|&nbsp; June 2026", sub_style),
    hr(), sp(2),
]

# ── 1. Overview ──
story += [Paragraph("1. Overview", h1)]
story += [Paragraph(
    "For this assignment, I built a Search Typeahead System that works somewhat like what you'd see in real search engines — "
    "where suggestions appear as you type. The goal was not just to make it functional, but to also simulate the kind of "
    "distributed backend infrastructure that a company like Google or Amazon would actually use at scale. "
    "So instead of a simple database lookup, I ended up building a custom Trie, a consistent hash ring for cache routing, "
    "a batch write buffer, and a live web dashboard on top of all of it.",
    body), hr()]

# ── 2. What I Built ──
story += [Paragraph("2. What I Built", h1)]
story += [Paragraph(
    "At a high level, the system has two paths — a read path and a write path. "
    "When a user types something into the search bar, the query goes to the cache first. "
    "The cache figures out which server to check using consistent hashing (more on that below). "
    "If the result is there, it returns immediately. If not, it falls back to the Trie, fetches the suggestions, "
    "and stores them in the cache for next time.",
    body)]
story += [Paragraph(
    "On the write side, when someone actually submits a search, the query doesn't go straight to the database. "
    "It lands in a batch buffer first. The buffer collects searches, groups identical ones together, "
    "and only writes to the Trie every 5 seconds (or when the buffer fills up). "
    "This cuts down on unnecessary writes quite a bit.",
    body), hr()]

# ── 3. Dataset ──
story += [Paragraph("3. Dataset", h1)]
story += [Paragraph(
    "I generated a dataset of 100,000 unique queries using a Zipfian distribution — "
    "meaning a small number of queries (like 'iphone' or 'amazon') are searched very frequently, "
    "while the majority of queries are rare. This is how real search traffic actually looks. "
    "The dataset is stored as a CSV file and gets indexed into the Trie on first boot. "
    "After that, the system saves a JSON snapshot so restarting is much faster.",
    body), hr()]

# ── 4. System Components ──
story += [Paragraph("4. System Components", h1)]

story += [Paragraph("4.1 The Trie (src/trie.js)", h2)]
story += [Paragraph(
    "This was probably the most interesting part to build. A Trie is a tree where each path from root to leaf "
    "spells out a word. For typeahead, when someone types 'iph', I just walk down three levels and find all "
    "suggestions beneath that node.",
    body)]
story += [Paragraph(
    "The tricky part was making it fast. A naive Trie would have to scan all child nodes to rank results, "
    "which gets slow with 100k queries. So I pre-computed and cached the Top 10 suggestions at every single node — "
    "both by overall popularity (all-time search count) and by trending score. "
    "This way, any lookup is just walking L characters down the tree and reading a pre-sorted list. "
    "No scanning, no sorting at query time.",
    body)]
story += [Paragraph(
    "For trending, I used this formula: recentScore = allTimeCount + (recentCount × 1000), where recentCount "
    "is how many times the query was searched in the last 2 minutes. The 1000 multiplier means even one "
    "recent search can temporarily push a query above historically popular ones.",
    body), sp(3)]

story += [Paragraph("4.2 Consistent Hashing (src/consistent-hash.js)", h2)]
story += [Paragraph(
    "I have 3 logical cache servers (CacheNode-A, B, C). To decide which one stores the suggestions for a "
    "given prefix, I use consistent hashing — the prefix gets hashed using FNV-1a (a fast 32-bit hash), "
    "and the result maps to a position on a ring. Whichever server 'owns' that position handles the cache.",
    body)]
story += [Paragraph(
    "I also added 20 virtual nodes per physical server (60 total positions on the ring). Without virtual nodes, "
    "with just 3 real positions, the distribution would be very uneven and one server would end up doing most of the work. "
    "Virtual nodes spread the load much more uniformly.",
    body), sp(3)]

story += [Paragraph("4.3 Cache Manager (src/cache-manager.js)", h2)]
story += [Paragraph(
    "The cache sits on top of the hash ring. Each cache node stores prefix → suggestions mappings with a 30-second TTL. "
    "When the batch writer flushes a query update, the cache entries for all prefixes of that query get invalidated. "
    "So if 'iphone' gets updated, entries for 'i', 'ip', 'iph', etc. are all cleared immediately.",
    body), sp(3)]

story += [Paragraph("4.4 Batch Writer (src/batch-writer.js)", h2)]
story += [Paragraph(
    "Every time someone submits a search, it goes into an in-memory buffer rather than being written directly to the Trie. "
    "The buffer flushes either every 5 seconds or when it hits 50 entries. Identical queries get grouped — "
    "if 100 people search 'iphone', that's 1 write of +100 instead of 100 separate writes. "
    "In my tests, this gave a 70% reduction in write operations.",
    body), hr()]

# ── 5. APIs ──
story += [Paragraph("5. REST API Endpoints", h1)]
api_data = [
    ['Method', 'Endpoint', 'What it does'],
    ['GET', '/suggest?q=<prefix>&mode=popular|recent', 'Returns top 10 typeahead suggestions'],
    ['POST', '/search', 'Adds a query to the batch write buffer'],
    ['GET', '/cache/debug?prefix=<p>', 'Shows which cache node handles a prefix'],
    ['GET', '/stats', 'Live metrics: latency, hit rate, write stats'],
    ['POST', '/flush', 'Forces the batch buffer to flush immediately'],
    ['POST', '/cache/clear', 'Clears all cache nodes manually'],
]
story += [tbl(api_data, [1.5*cm, 7.5*cm, None]), hr()]

# ── 6. Dashboard ──
story += [Paragraph("6. Web Dashboard", h1)]
story += [Paragraph(
    "I built a live dashboard to visualize everything. It has three panels. "
    "The left panel is the actual search interface — type a query and get live suggestions with the matched characters "
    "highlighted. You can toggle between popularity and trending mode, and use arrow keys to navigate suggestions.",
    body)]
story += [Paragraph(
    "The middle panel draws the consistent hash ring on an HTML5 canvas. As you type, a pointer moves around the ring "
    "showing exactly where your prefix hashes to and which cache node it lands on. I thought this was a cool way to "
    "actually see the hashing in action instead of just reading about it.",
    body)]
story += [Paragraph(
    "The right panel shows real-time metrics — p50/p95 read latency, cache hit rate per node, pending write buffer, "
    "and write reduction rate. There are also buttons to force-flush the buffer or clear the cache manually.",
    body), hr()]

# ── 7. Test Results ──
story += [Paragraph("7. Test Results", h1)]
story += [Paragraph("I wrote automated tests covering all major components. All 22 passed.", body)]
test_data = [
    ['Test Suite', 'Tests', 'Result'],
    ['Trie prefix matching and result sorting', '6', '✅ Pass'],
    ['Consistent hashing determinism and node routing', '3', '✅ Pass'],
    ['Cache TTL expiry and hit/miss behavior', '3', '✅ Pass'],
    ['Batch write aggregation and reduction rate', '7', '✅ Pass'],
    ['Recency-aware trending ranking', '2', '✅ Pass'],
    ['Performance benchmark (1,000 lookups)', '1', '✅ Pass'],
    ['Total', '22', '✅ 22 / 22'],
]
story += [tbl(test_data, [9*cm, 2*cm, None]), hr()]

# ── 8. Performance ──
story += [Paragraph("8. Performance Numbers", h1)]
perf_data = [
    ['Metric', 'Value'],
    ['p95 Read Latency', '0.0007 ms'],
    ['p50 Read Latency', '0.0003 ms'],
    ['Average Read Latency', '0.0004 ms'],
    ['Write Reduction Rate', '70%'],
    ['Cache Hit Rate (repeat reads)', '100% within TTL window'],
    ['Dataset Size', '100,000 queries'],
]
story += [tbl(perf_data, [7*cm, None], header=True)]
story += [Paragraph(
    "The sub-millisecond read latency is mainly because of the node-level caching in the Trie — "
    "no tree traversal happens at query time, it is just walking a few characters and reading a pre-built list.",
    note), hr()]

# ── 9. Design Decisions ──
story += [Paragraph("9. Design Decisions and Trade-offs", h1)]
story += [Paragraph(
    "A few things I had to think through carefully:",
    body)]
story += [Paragraph(
    "<b>Why cache at each Trie node?</b> The alternative is scanning the subtree on every read. "
    "That is fine for small datasets but gets slow quickly. Pre-caching means reads are always fast, "
    "at the cost of a more complex write path (updates have to bubble up the ancestor chain).",
    body)]
story += [Paragraph(
    "<b>Why consistent hashing instead of simple modulo?</b> If I use key % 3 and add a 4th server later, "
    "almost every key remaps. Consistent hashing means only about 1/4 of keys need to move. "
    "Much less disruption.",
    body)]
story += [Paragraph(
    "<b>Batch buffer risk:</b> If the server crashes, up to 5 seconds of buffered searches are lost. "
    "I handle this with a graceful shutdown hook that flushes the buffer before the process exits. "
    "A more robust solution would be a write-ahead log, but that felt beyond scope for this assignment.",
    body), hr()]

# ── 10. How to Run ──
story += [Paragraph("10. How to Run", h1)]
steps_data = [
    ['Step', 'Command'],
    ['Install dependencies', 'npm install'],
    ['Generate dataset', 'npm run generate-dataset'],
    ['Index into Trie', 'npm run load-dataset'],
    ['Run all tests', 'npm test'],
    ['Start server', 'npm start  →  open http://localhost:3000'],
]
story += [tbl(steps_data, [5*cm, None])]

story += [sp(8), hr()]
story += [Paragraph(
    "HLD101 — June 2026  |  Ishika Sharma  |  github.com/IshikaSharma04/HLD-PROJECT",
    ParagraphStyle('foot', fontSize=7.5, fontName='Helvetica', alignment=TA_CENTER, textColor=colors.HexColor('#999'))
)]

doc.build(story)

import os
size = os.path.getsize(pdf_path)
print(f"PDF generated: {size} bytes ({size/1024:.1f} KB)")
