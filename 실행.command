#!/bin/bash
# 이 파일이 있는 폴더(web)로 이동
cd "$(dirname "$0")"
# 서버가 켜질 시간을 2초 준 뒤 브라우저로 박물관 주소를 엶
(sleep 2; open "http://localhost:8000") &
# 안내 글
echo "밈 박물관 서버 실행 중: http://localhost:8000  (끝내려면 이 창에서 Ctrl+C)"
# web 폴더를 작은 웹 서버로 띄움. 예전 파일이 브라우저에 남아 새 파일과 섞이지 않게 "저장하지 말 것"(no-store)을 함께 보냄
python3 -c '
# 파이썬에 들어 있는 웹 서버를 불러옴
import http.server as h
# 기본 파일 서버를 물려받아 한 가지만 바꿈
class NoStore(h.SimpleHTTPRequestHandler):
    # 응답 머리글을 마무리할 때
    def end_headers(self):
        # 캐시 금지 머리글을 붙임
        self.send_header("Cache-Control", "no-store")
        # 원래 하던 마무리
        super().end_headers()
# 전과 같은 8000번 포트로 실행 (끝내는 법도 Ctrl+C 그대로)
h.test(HandlerClass=NoStore, ServerClass=h.ThreadingHTTPServer, port=8000)
'
