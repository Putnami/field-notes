# usage: python3 payload.py <html>...  -> HTML bytes, bytes of the <script> tags pushing the inline RSC payload, decoded payload bytes
import re, json, sys
for p in sys.argv[1:]:
    s = open(p, 'rb').read()
    tags = re.findall(rb'<script>self\.__next_f\.push\((.*?)\)</script>', s, re.S)
    dec = 0
    for t in tags:
        v = json.loads(t)
        if len(v) > 1 and isinstance(v[1], str): dec += len(v[1].encode())
    print(p.split('/')[-1], 'html', len(s), 'script tags', sum(len(t) for t in tags) , 'decoded payload', dec)
