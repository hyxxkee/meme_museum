// app.js : 밈 박물관 화면을 그리는 코드. 밈 목록은 museum_data.js에서만 읽음

// analyze.R이 만든 밈 목록 (없으면 빈 목록)
const MEMES = window.MUSEUM_DATA || [];
// 분석 마지막 날짜 (analyze.R의 end_day와 같음)
const DATA_DATE = "2026-11-27";
// 전시실은 신호등과 1:1 (이 표 순서가 방 순서)
const HALLS = {
  "🟢": { name: "전시 중", guide: "지금 써도 좋은 밈", color: "#3E5A6B" },
  "🟡": { name: "폐관 예정", guide: "아직 입장은 되지만, 서둘러야 해요", color: "#5E6438" },
  "🔴": { name: "전시 종료", guide: "이미 식은 밈이에요", color: "#6A2A30" },
};
// 전시실 순서
const ROOM_ORDER = Object.values(HALLS).map((h) => h.name);
// 전시실 한 줄 안내
const ROOM_INFO = Object.fromEntries(Object.values(HALLS).map((h) => [h.name, h.guide]));
// 전시실 대표색
const ROOM_COLOR = Object.fromEntries(Object.values(HALLS).map((h) => [h.name, h.color]));
// 신호 이름 = 전시실 이름 (데이터의 신호 값은 화면에 그대로 보이지 않고 이 글자로 바꿈)
const SIGNAL_TEXT = Object.fromEntries(Object.entries(HALLS).map(([s, h]) => [s, h.name]));
// 밈마다 전시실 이름을 신호등으로 정함
MEMES.forEach((m) => (m.room = HALLS[m.signal].name));
// 신호 색 이름 (style.css의 점 색)
const SIGNAL_CLASS = { "🟢": "green", "🟡": "amber", "🔴": "red" };
// 지금 열린 유튜브 플레이어
let player = null;
// 유튜브 API가 준비될 때까지 기다리는 약속
let ytReady = null;
// 지금 들어와 있는 방 이름 (로비면 null)
let currentRoom = null;
// 드래그 상태
const drag = { on: false, moved: false, x: 0, left: 0 };
// id로 태그를 찾는 짧은 함수
const $ = (id) => document.getElementById(id);

// 태그를 만들고 클래스와 글자를 넣는 도우미
function el(tag, cls, text) {
  // 새 태그를 만듦
  const e = document.createElement(tag);
  // 클래스가 있으면 붙임
  if (cls) e.className = cls;
  // 글자는 HTML로 해석하지 않고 그대로 넣음 (댓글 등 안전)
  if (text != null) e.textContent = text;
  // 만든 태그를 돌려줌
  return e;
}

// 0~1 비율을 "37%" 같은 글자로 바꿈 (값이 없으면 –)
const pct = (x) => (x == null ? "–" : Math.round(x * 100) + "%");
// "web/images/a.png"처럼 저장된 경로를 웹 폴더 기준 주소로 바꿈
const webPath = (p) => encodeURI(String(p).replace(/^web\//, ""));
// 유튜브 영상 번호로 바깥 주소를 만듦
const ytUrl = (id) => "https://www.youtube.com/watch?v=" + id;

// 곡선은 시작일 30일 전부터만 잘라서 돌려줌 (full이 참이거나 시작일 없음이면 전체)
function shownCurve(m, full) {
  // 전체를 보여 줄 경우
  if (full || !m.metrics.start_date) return m.curve;
  // 시작일에서 30일을 뺀 날짜
  const from = new Date(new Date(m.metrics.start_date).getTime() - 30 * 86400000).toISOString().slice(0, 10);
  // 그 날짜가 든 주부터 남김 (주 날짜는 월요일이라 6일 여유를 둠)
  const cut = m.curve.filter((p) => p.date >= new Date(new Date(from).getTime() - 6 * 86400000).toISOString().slice(0, 10));
  // 남은 점이 너무 적으면 전체를 씀
  return cut.length >= 2 ? cut : m.curve;
}

// 검색 곡선을 SVG 그림으로 만듦 (marks: 정점·시작일 표시)
function curveSvg(curve, w, h, marks) {
  // SVG 전용 이름표
  const NS = "http://www.w3.org/2000/svg";
  // 그림판을 만듦
  const svg = document.createElementNS(NS, "svg");
  // 그림판 크기 (화면 폭에 맞춰 늘어남)
  svg.setAttribute("viewBox", "0 0 " + w + " " + h);
  // 디자인 클래스
  svg.setAttribute("class", "curve");
  // 화면 읽기 프로그램용 설명
  svg.setAttribute("role", "img");
  // 곡선이 없으면 빈 그림판
  if (!curve || curve.length === 0) return svg;
  // 가장 큰 값 (0이면 1로 나눔)
  const max = Math.max(...curve.map((p) => p.value)) || 1;
  // 순서 번호를 가로 위치로 바꿈
  const x = (i) => (curve.length > 1 ? 4 + (i * (w - 8)) / (curve.length - 1) : w / 2);
  // 값을 세로 위치로 바꿈 (위쪽에 글자 자리 16px 남김)
  const y = (v) => h - 4 - (v / max) * (h - 20);
  // 선을 만듦
  const line = document.createElementNS(NS, "polyline");
  // 점들을 이어 선으로 만듦
  line.setAttribute("points", curve.map((p, i) => x(i).toFixed(1) + "," + y(p.value).toFixed(1)).join(" "));
  // 선을 붙임
  svg.append(line);
  // 표시할 것마다 반복
  (marks || []).forEach((mk) => {
    // 날짜가 없으면 건너뜀
    if (!mk.date) return;
    // 그 날짜가 속한 주(그 날짜 이하의 마지막 주)를 찾음
    let i = curve.findIndex((p) => p.date > mk.date) - 1;
    // 끝까지 없으면 마지막 주
    if (i < -1) i = curve.length - 1;
    // 첫 주보다 앞이면 첫 주
    if (i < 0) i = 0;
    // 정점은 주 평균 때문에 옆 주가 더 높을 수 있어, 앞뒤 1주 중 가장 높은 주에 점을 찍음 (글자는 실제 정점일)
    if (mk.kind === "peak") i = [i - 1, i, i + 1].filter((j) => j >= 0 && j < curve.length).reduce((a, j) => (curve[j].value > curve[a].value ? j : a), i);
    // 글자를 만듦
    const t = document.createElementNS(NS, "text");
    // 글자 내용
    t.textContent = mk.label + " " + mk.date;
    // 오른쪽 끝에 가까우면 글자를 왼쪽으로 붙임
    t.setAttribute("text-anchor", x(i) > w * 0.7 ? "end" : "start");
    // 글자 가로 위치
    t.setAttribute("x", x(i) + (x(i) > w * 0.7 ? -6 : 6));
    // 정점은 점 옆(시작 글자와 안 겹치게 30px 아래부터), 시작일은 맨 위
    t.setAttribute("y", mk.kind === "peak" ? Math.max(30, y(curve[i].value) + 4) : 12);
    // 정점이면 빨간 점, 시작일이면 점선
    if (mk.kind === "peak") {
      // 점을 만듦
      const c = document.createElementNS(NS, "circle");
      // 점 위치와 크기
      c.setAttribute("cx", x(i)); c.setAttribute("cy", y(curve[i].value)); c.setAttribute("r", 4);
      // 정점 색 클래스
      c.setAttribute("class", "peak");
      // 점을 붙임
      svg.append(c);
    } else {
      // 세로 점선을 만듦
      const l = document.createElementNS(NS, "line");
      // 점선 위치 (위에서 아래까지)
      l.setAttribute("x1", x(i)); l.setAttribute("x2", x(i)); l.setAttribute("y1", 16); l.setAttribute("y2", h - 2);
      // 점선 클래스
      l.setAttribute("class", "start");
      // 점선을 붙임
      svg.append(l);
    }
    // 글자를 붙임
    svg.append(t);
  });
  // 완성된 그림을 돌려줌
  return svg;
}

// 신호등에 맞춰 마케터용 한 줄을 데이터로 만듦
function marketerLine(m) {
  // 지표 묶음
  const k = m.metrics;
  // 추세 글자 (없으면 –)
  const tr = k.trend_14d == null ? "–" : "×" + Number(k.trend_14d).toFixed(2);
  // 초록: 지금 써 볼 만함
  if (m.signal === "🟢") return "현재 정점의 " + pct(k.current_7d) + ", 최근 추세 " + tr + "입니다. 반응이 남아 있어 짧은 캠페인에 맞습니다.";
  // 노랑: 식는 중
  if (m.signal === "🟡") return "정점(" + k.peak_date + ") 대비 " + pct(k.current_7d) + "입니다. 이미 아는 사람을 겨냥한 가벼운 패러디에 맞습니다.";
  // 빨강: 지나감
  if (k.current_7d >= 0.1) return "정점(" + k.peak_date + ") 대비 " + pct(k.current_7d) + "지만 정점 전 평소 검색 수준 안이라 유행이 지났다고 봅니다. '그때 그 밈' 같은 회고 콘텐츠에 맞습니다.";
  return "정점(" + k.peak_date + ") 대비 " + pct(k.current_7d) + "로 유행이 지났습니다. '그때 그 밈' 같은 회고 콘텐츠에 맞습니다.";
}

// 유튜브 IFrame API를 한 번만 불러옴
function loadYT() {
  // 이미 부르는 중이면 같은 약속을 돌려줌
  if (ytReady) return ytReady;
  // API가 준비되면 풀리는 약속을 만듦
  ytReady = new Promise((resolve) => {
    // 유튜브가 준비되면 이 함수를 불러 줌
    window.onYouTubeIframeAPIReady = resolve;
    // 유튜브 스크립트 태그를 만듦
    const s = document.createElement("script");
    // 유튜브 공식 주소
    s.src = "https://www.youtube.com/iframe_api";
    // 문서에 붙여 내려받음
    document.head.append(s);
  });
  // 약속을 돌려줌
  return ytReady;
}

// ───── 공통 플레이어 (영사 창, 상세 창, 액자 앞 자동재생이 함께 씀) ─────
let loopOn = true; // 반복 설정 (전체 공통 1개)
try { loopOn = localStorage.getItem("loop_v5") !== "0"; } catch (e) { loopOn = true; } // 저장값 읽기
let mainCtl = null; // 영사 창·상세 창의 플레이어 조종기
const isVideo = (m) => Boolean(m.video && (m.video.type === "youtube" || m.video.type === "shorts")); // 재생할 수 있는 영상인지
const loopText = () => "구간 반복 " + (loopOn ? "켬" : "끔"); // 토글 글자
// 반복 설정을 바꾸고 모든 토글 글자를 맞춤
function toggleLoop() {
  loopOn = !loopOn; // 반대로
  try { localStorage.setItem("loop_v5", loopOn ? "1" : "0"); } catch (e) { /* 저장 못 해도 계속 */ } // 저장
  document.querySelectorAll(".loop-btn").forEach((b) => { b.textContent = loopText(); b.setAttribute("aria-pressed", String(loopOn)); }); // 화면 갱신
}
// 반복 토글과 다시 재생 버튼 한 쌍을 만듦 (처음엔 둘 다 숨김)
function playControls() {
  const row = el("div", "play-controls"); // 버튼 줄
  const replay = el("button", "btn ghost replay", "처음부터 다시"); // 다시 재생
  const loop = el("button", "btn ghost loop-btn", loopText()); // 반복 토글
  loop.setAttribute("aria-pressed", String(loopOn)); // 눌림 상태
  loop.onclick = toggleLoop; // 누르면 바꿈
  replay.hidden = loop.hidden = true; // 숨김
  row.append(loop, replay); // 담기
  return { row, loop, replay }; // 돌려줌
}
// target 자리에 유튜브 플레이어를 만들고 조종기를 돌려줌
function attachPlayer(m, target, ui, opt) {
  const clip = m.clip && m.clip.end_sec != null ? m.clip : null; // 구간 (없으면 null)
  const start = clip ? clip.start_sec : 0; // 시작 초
  const ctl = { yt: null, timer: 0, dead: false, ready: false, eligible: Boolean(clip), ended: false }; // 상태
  // 끝에 닿았을 때: 반복이면 처음으로, 아니면 멈추고 다시 재생 버튼
  const atEnd = () => {
    if (ctl.eligible && loopOn) { ctl.yt.seekTo(start, true); ctl.yt.playVideo(); return; } // 반복
    if (ctl.ended) return; // 이미 처리
    ctl.ended = true; // 기록
    ctl.yt.pauseVideo(); // 멈춤
    if (ctl.eligible) ui.replay.hidden = false; // 다시 재생 보이기
  };
  // 20초 이하 쇼츠인지 확인해 토글을 보임
  const checkShort = () => {
    const len = ctl.yt.getDuration ? ctl.yt.getDuration() : 0; // 전체 길이
    if (!ctl.eligible && m.video.type === "shorts" && len > 0 && len <= 20) ctl.eligible = true; // 짧은 쇼츠
    ui.loop.hidden = !ctl.eligible; // 토글 표시
  };
  ui.replay.onclick = () => { ctl.ended = false; ui.replay.hidden = true; ctl.yt.seekTo(start, true); ctl.yt.playVideo(); }; // 구간 처음부터
  // 플레이어와 타이머를 정리
  ctl.destroy = () => {
    ctl.dead = true; // 폐기 표시
    clearInterval(ctl.timer); // 타이머 정리
    if (ctl.yt && ctl.yt.destroy) ctl.yt.destroy(); // 플레이어 제거
    ctl.yt = null; // 비움
  };
  loadYT().then(() => {
    if (ctl.dead || !document.body.contains(target)) return; // 그새 닫혔으면 그만
    const vars = { playsinline: 1, rel: 0, autoplay: opt.autoplay ? 1 : 0, start: start }; // 기본 설정
    if (opt.mini) Object.assign(vars, { controls: 0, disablekb: 1, mute: 1 }); // 액자 안: 조작 없이 음소거
    ctl.yt = new YT.Player(target, { videoId: m.video.video_id_or_file, playerVars: vars, events: {
      onReady: (e) => {
        if (ctl.dead) return; // 폐기됨
        ctl.ready = true; // 준비됨
        checkShort(); // 짧은 쇼츠 확인
        if (opt.autoplay) {
          if (opt.mini && !opt.sound()) e.target.mute(); else e.target.unMute(); // 소리 설정
          e.target.playVideo(); // 재생
          setTimeout(() => { if (ctl.dead || !ctl.yt) return; const st = ctl.yt.getPlayerState(); if (st !== 1 && st !== 3 && st !== 0 && !ctl.ended) { ctl.yt.mute(); ctl.yt.playVideo(); } }, 1500); // 브라우저가 막으면 음소거로
        }
        ctl.timer = setInterval(() => { // 0.1초마다 구간 끝 확인
          if (!ctl.yt || !ctl.yt.getCurrentTime) return; // 준비 전
          if (clip && ctl.yt.getPlayerState() === 1) { if (ctl.yt.getCurrentTime() >= clip.end_sec - 0.05) atEnd(); else if (ctl.ended) { ctl.ended = false; ui.replay.hidden = true; } } // 구간 끝
        }, 100);
      },
      onStateChange: (e) => { if (ctl.dead) return; if (e.data === 1) checkShort(); if (e.data === 0) { ctl.ended = false; atEnd(); } }, // 영상 끝
    } });
    if (!opt.mini) player = ctl.yt; // 점검용으로 기억
  });
  return ctl; // 조종기
}
// 영사 창·상세 창의 플레이어를 정리
function stopMain() {
  if (mainCtl) mainCtl.destroy(); // 제거
  mainCtl = null; // 비움
  player = null; // 비움
}

// 대표 자료 상자를 만듦 (autoplay: 바로 재생할지)
function videoBlock(m, autoplay) {
  const v = m.video; // 대표 자료
  if (!v || !v.type) return null; // 없으면 끝
  const box = el("div", "video"); // 상자
  const val = v.video_id_or_file; // 번호·주소·경로
  if (v.type === "youtube" || v.type === "shorts") {
    const holder = el("div", isVertical(m) ? "player shorts" : "player"); // 영상 틀 (세로 영상은 세로 틀)
    const target = el("div"); // 유튜브가 바꿔 끼울 자리
    holder.append(target); // 넣기
    const ui = playControls(); // 반복·다시 재생
    const a = el("a", "yt-link", "YouTube에서 열기"); // 항상 보이는 바깥 링크
    a.href = ytUrl(val); a.target = "_blank"; a.rel = "noopener"; // 새 탭
    box.append(holder, ui.row, a, el("p", "caption", v.title || "")); // 조립
    if (location.protocol === "file:") box.append(el("p", "caption", "파일로 열면 유튜브가 재생을 막을 수 있습니다(오류 153). 실행.command로 열거나 YouTube에서 여십시오.")); // 안내
    setTimeout(() => { if (!document.body.contains(target)) return; stopMain(); mainCtl = attachPlayer(m, target, ui, { autoplay: Boolean(autoplay) }); }); // 화면에 붙은 뒤 생성
  } else if (v.type === "image") {
    const img = el("img", "exhibit-img"); // 이미지
    img.src = webPath(val); img.alt = m.name + " 관련 이미지"; // 주소와 설명
    box.append(img, el("p", "caption", "출처: " + (v.source || "–"))); // 출처
  } else {
    const a = el("a", "linkcard", /instagram/.test(val) ? "Instagram에서 보기" : "원본에서 보기"); // 링크 카드
    a.href = /^https?:/.test(val) ? val : ytUrl(val); a.target = "_blank"; a.rel = "noopener"; // 새 탭
    box.append(a); // 넣기
  }
  return box; // 돌려줌
}

// 신호 표시 하나: 색 점 + 글자
function signalBadge(sig, withGuide) {
  // 감싸는 칸
  const s = el("span", "status");
  // 점과 글자를 넣음
  s.append(el("span", "dot " + (SIGNAL_CLASS[sig] || "")), document.createTextNode((SIGNAL_TEXT[sig] || "") + (withGuide === true && HALLS[sig] ? " · " + HALLS[sig].guide : "")));
  // 만든 것을 돌려줌
  return s;
}

// 신호별 밈 개수
const countOf = (list, sig) => list.filter((m) => m.signal === sig).length;
// 점 + 숫자 묶음 (화면 읽기용 이름 포함)
function countRow(list) {
  // 신호 세 가지마다 하나씩
  return Object.keys(SIGNAL_TEXT).map((sig) => {
    // 칸
    const c = el("span", "count");
    // 마우스를 올리거나 읽어 줄 때의 설명
    c.title = SIGNAL_TEXT[sig];
    // 설명을 접근성 이름으로도 지정
    c.setAttribute("aria-label", SIGNAL_TEXT[sig] + " " + countOf(list, sig) + "개");
    // 점과 숫자
    c.append(el("span", "dot " + SIGNAL_CLASS[sig]), document.createTextNode(countOf(list, sig)));
    // 돌려줌
    return c;
  });
}

// 전시실별로 밈을 묶음 (방 이름은 데이터에서도 읽음)
function rooms() {
  // 정해 둔 순서 + 데이터에만 있는 방 이름
  const names = [...new Set([...ROOM_ORDER, ...MEMES.map((m) => m.room)])];
  // 이름·밈 목록·색을 묶음
  return names.map((n) => ({ name: n, memes: MEMES.filter((m) => m.room === n), color: ROOM_COLOR[n] || "#7A6E62" }));
}

// 유튜브 썸네일 주소
const thumbUrl = (id) => "https://i.ytimg.com/vi/" + id + "/hqdefault.jpg";

// 그림이 없을 때의 글자 포스터
function poster(m) {
  const p = el("span", "poster"); // 포스터 칸
  const reel = /instagram/.test((m.video && m.video.video_id_or_file) || ""); // 인스타 릴스인지
  p.append(el("strong", "", m.name), el("span", "", reel ? "Instagram Reel" : "미리보기 없음")); // 이름과 종류
  return p; // 돌려줌
}

// 데이터에는 일반 영상(youtube)으로 적혀 있지만 원본 썸네일이 세로 9:16인 영상 번호 (데이터 파일은 고치지 않음)
const VERTICAL_IDS = new Set(["iwspVyAedqM", "hoVJeMcSeto", "AW7MiY3-pso", "lIqwLsFw3LQ"]); // 빼난지원금, L을 가져가, 윤정아 왜요쌤, 거제 야호
// 세로 영상인지: 데이터의 종류가 shorts이거나 위 목록에 있음
const isVertical = (m) => Boolean(m.video && (m.video.type === "shorts" || VERTICAL_IDS.has(m.video.video_id_or_file)));
// 액자 모양: 세로 영상은 9:16(short), 가로 영상은 16:9(wide), 이미지 등은 기존 세로(tall)
const shapeOf = (m) => (isVertical(m) ? "tall short" : m.video && m.video.type === "youtube" ? "wide" : "tall");

// 액자나 격자에 넣을 그림 (유튜브 썸네일 / 이미지 / 글자 포스터)
function picture(m) {
  const v = m.video || {}; // 대표 자료
  const val = v.video_id_or_file || ""; // 저장 값
  const yt = v.type === "youtube" || v.type === "shorts" || (v.type === "link" && !/^https?:/.test(val)); // 유튜브인지
  const box = el("span", v.type === "image" ? "pic contain" : "pic"); // 이미지형은 잘리지 않게
  // 유튜브는 큰 썸네일부터 차례로, 이미지는 그 파일 하나
  const list = yt ? ["maxresdefault", "sddefault", "hqdefault"].map((n) => "https://i.ytimg.com/vi/" + val + "/" + n + ".jpg") : v.type === "image" ? [webPath(val)] : [];
  if (!list.length) { box.append(poster(m)); return box; } // 그림이 없으면 포스터
  const img = el("img"); // 그림 태그
  let i = 0; // 몇 번째 후보인지
  const next = () => { i += 1; if (i < list.length) img.src = list[i]; else box.replaceChildren(poster(m)); }; // 다음 후보, 다 실패하면 포스터
  img.alt = m.name + " 대표 이미지"; // 대체 글
  img.draggable = false; // 끌려 나오지 않게
  img.onerror = next; // 못 불러오면 다음 후보
  img.onload = () => { if (yt && img.naturalWidth <= 120) next(); }; // 빈 회색 그림(폭 120)도 다음 후보
  img.src = list[0]; // 첫 후보부터 시도
  box.append(img); // 칸에 넣음
  return box; // 돌려줌
}

// 직접 그린 관람객 실루엣 (머리, 몸, 두 다리)
const guestSvg = () => '<svg class="person" viewBox="-30 -110 60 112" width="60" height="112"><g fill="#4A463F"><circle cx="0" cy="-92" r="13"/><path d="M-15 -42 Q-18 -76 0 -76 Q18 -76 15 -42 Z"/></g><g stroke="#4A463F" stroke-width="9" stroke-linecap="round" fill="none"><path class="leg a" d="M-6 -42 L-8 -4"/><path class="leg b" d="M6 -42 L8 -4"/></g></svg>';
// 신호 색 점 SVG (이모지 대신)
const dotSvg = (cls) => '<svg width="10" height="10" viewBox="0 0 10 10" class="sdot ' + cls + '" aria-hidden="true"><circle cx="5" cy="5" r="5"/></svg>';
// 로비에서 지금 고른 문 번호
let doorIndex = 0;

// 로비를 그림: 문 3개와 문패, 작은 표지판
function renderLobby() {
  $("lobby-lead").replaceChildren("밈 " + MEMES.length + "점 중 지금 써도 좋은 밈 " + countOf(MEMES, "🟢") + "점 · ", el("span", "nowrap", DATA_DATE + " 기준")); // 결론 (날짜는 한 덩어리)
  $("lobby-counts").replaceChildren(...countRow(MEMES)); // 신호 개수
  $("lobby-guest").innerHTML = guestSvg(); // 관람객
  $("lobby-guest").getAnimations().forEach((a) => a.cancel()); // 처음 자리로
  $("hall-scene").getAnimations().forEach((a) => a.cancel()); // 확대 풀기
  $("room-cards").replaceChildren(...rooms().map((r, i) => {
    const open = r.memes.length > 0; // 작품이 있는지
    const d = el("button", open ? "door-card" : "door-card locked"); // 문 버튼
    d.style.setProperty("--room", r.color); // 대표색
    d.dataset.room = r.name; // 방 이름표
    const plate = el("span", "door-plate"); // 위 문패
    plate.append(el("span", "room-mark"), el("strong", "", r.name)); // 네모와 이름
    const door = el("span", "door-frame"); // 문틀
    door.append(el("span", "door-light"), el("span", "leaf-l"), el("span", "leaf-r")); // 빛과 두 문짝
    if (!open) door.insertAdjacentHTML("beforeend", '<svg class="lock" viewBox="0 0 24 28" width="28" height="32" aria-hidden="true"><rect x="3" y="12" width="18" height="14" rx="2" fill="#fff" stroke="#8A6A2B" stroke-width="2"/><path d="M7 12V8a5 5 0 0 1 10 0v4" fill="none" stroke="#8A6A2B" stroke-width="2"/></svg>'); // 자물쇠
    const sign = el("span", "door-sign"); // 아래 표지판
    if (open) sign.append(el("span", "door-guide", ROOM_INFO[r.name]), el("span", "door-count", r.memes.length + "점")); // 안내와 그 방의 작품 수
    else sign.append(el("span", "", "해당 밈 없음")); // 잠긴 방
    d.append(plate, door, sign); // 조립
    d.onfocus = () => (doorIndex = i); // 고른 문 기억
    d.onclick = () => enterDoor(d, r); // 누르면 걸어감
    return d; // 돌려줌
  }));
}

// 문까지 걸어가 문 두 짝이 열린 뒤 입장
const DOOR_MS = 700; // 문이 열리는 시간 (style.css의 .7s와 같음)
let doorRun = null; // 진행 중인 문 열기 (없으면 null). 있는 동안은 다른 문이 눌리지 않음
// 문 열기를 정리함 (방에 들어갈 때, 뒤로 가기로 그만둘 때)
function cancelDoor() {
  if (!doorRun) return; // 진행 중이 아니면 끝
  doorRun.anims.forEach((a) => a.cancel()); // 걷기·확대를 원래대로 (안 풀면 로비의 문이 안 보임)
  doorRun.door.classList.remove("open"); // 문 닫기
  $("lobby-guest").classList.remove("walking"); // 다리 멈춤
  sfxWalk(false); // 발소리 멈춤
  doorRun = null; // 잠금 해제
}
async function enterDoor(d, r) {
  if (doorRun) return; // 열리는 중에는 두 번 누름·다른 문 무시
  const still = reduced() || window.matchMedia("(prefers-reduced-motion: reduce)").matches; // 움직임 줄이기
  if (!r.memes.length) { // 잠긴 문: 열지 않고 안내와 살짝 흔들림만
    $("empty-panel").hidden = false;
    if (!still) d.querySelector(".door-frame").animate([{ transform: "translateX(0)" }, { transform: "translateX(-3px)" }, { transform: "translateX(3px)" }, { transform: "translateX(-2px)" }, { transform: "translateX(0)" }], 280);
    return;
  }
  const go = () => { history.replaceState(null, "", "#room=" + encodeURIComponent(r.name)); route(); }; // 방으로 이동 (방문 기록을 쌓지 않음)
  if (still) return go(); // 움직임 줄이기면 바로
  const run = (doorRun = { door: d, anims: [] }); // 잠금
  const play = (node, frames, opt) => { const a = node.animate(frames, opt); run.anims.push(a); return a.finished.catch(() => {}); }; // 한 동작
  const guest = $("lobby-guest"), g = guest.getBoundingClientRect(), t = d.querySelector(".door-frame").getBoundingClientRect(); // 위치 계산
  guest.classList.add("walking"); // 다리 흔들기
  sfxWalk(true); // 발소리
  await play(guest, [{ transform: "translate(0,0) scale(1)" }, { transform: "translate(" + (t.left + t.width / 2 - g.left - g.width / 2) + "px," + (t.bottom - g.bottom) + "px) scale(.8)" }], { duration: 800, fill: "forwards" }); // 0.8초 걷기
  if (doorRun !== run) return; // 그새 그만둠
  guest.classList.remove("walking"); // 멈춤
  sfxWalk(false); // 발소리 멈춤
  d.classList.add("open"); // 문 열기
  sound.creak(DOOR_MS / 1000); // 문 삐걱 (열리는 시간만큼)
  await new Promise((ok) => setTimeout(ok, DOOR_MS)); // 다 열릴 때까지
  if (doorRun !== run) return; // 그새 그만둠
  const scene = $("hall-scene"), s = scene.getBoundingClientRect(); // 장면 위치
  scene.style.transformOrigin = (t.left + t.width / 2 - s.left) + "px " + (t.top + t.height / 2 - s.top) + "px"; // 문을 중심으로
  await play(scene, [{ transform: "scale(1)", opacity: 1 }, { transform: "scale(2.2)", opacity: 0 }], { duration: 400, fill: "forwards", easing: "ease-in" }); // 열린 문으로 들어감
  if (doorRun !== run) return; // 그새 그만둠
  go(); // 입장 (route가 cancelDoor로 정리)
}

// ───── 시작 화면 → 로비 연출 ─────
let intro = null; // 진행 중인 연출 (없으면 null)
// 로비로 넘어감
function arriveLobby() {
  history.pushState(null, "", "#lobby"); // 로비 주소
  route(); // 화면 갱신
  if (!boardSeen()) openBoard(); // 처음이면 안내판
}
// 입장 연출: 걷기 → 확대 → 문 열림 → 흰 페이드
async function playIntro() {
  if (intro) return; // 이미 진행 중
  loadYT(); // 유튜브 준비
  const run = { skip: null, anims: [] }; // 건너뛰기 정보
  intro = run; // 기록
  $("entry").classList.add("playing"); // 글과 버튼 숨김
  const skipped = new Promise((ok) => (run.skip = ok)); // 키를 누르면 풀림
  const play = (node, frames, ms) => { const a = node.animate(frames, { duration: ms, fill: "forwards", easing: "ease-in-out" }); run.anims.push(a); return Promise.race([a.finished.catch(() => {}), skipped.then(() => "skip")]); }; // 한 동작
  const fade = $("fade"); // 흰 막
  fade.hidden = false; // 보이기 준비
  let stop = false; // 건너뛰었는지
  skipped.then(() => (stop = true)); // 표시
  if (reduced()) { await play(fade, [{ opacity: 0 }, { opacity: 1 }], 200); } // 줄이기: 0.2초 페이드만
  else {
    fade.style.opacity = 0; // 처음엔 투명
    $("walker").classList.add("walking"); // 다리 흔들기
    sfxWalk(true); // 계단까지 발소리
    await play($("walker"), [{ transform: "translate(150px,600px) scale(1.6)" }, { transform: "translate(600px,546px) scale(1.2)" }], 1200); // 계단까지 1.2초
    $("walker").classList.remove("walking"); // 멈춤
    sfxWalk(false); // 발소리 멈춤
    if (!stop) await play($("facade"), [{ transform: "scale(1)" }, { transform: "scale(3)" }], 1200); // 문으로 확대 1.2초
    if (!stop) sound.creak(); // 문 삐걱 (열림과 같이)
    if (!stop) { play($("door-left"), [{ transform: "scaleX(1)" }, { transform: "scaleX(.1) skewY(-8deg)" }], 900); await play($("door-right"), [{ transform: "scaleX(1)" }, { transform: "scaleX(.1) skewY(8deg)" }], 900); } // 문이 경첩을 축으로 안쪽으로 열림
    if (!stop) await play(fade, [{ opacity: 0 }, { opacity: 1 }], 400); // 흰 페이드
  }
  fade.style.opacity = 1; // 흰 상태에서
  arriveLobby(); // 로비로 바꿈
  run.anims.forEach((a) => a.cancel()); // 시작 화면은 원래대로
  $("walker").classList.remove("walking"); // 다리 멈춤
  fade.style.opacity = 0; // 투명하게
  await fade.animate([{ opacity: 1 }, { opacity: 0 }], reduced() ? 200 : 400).finished.catch(() => {}); // 밝아짐
  fade.hidden = true; // 치움
  $("entry").classList.remove("playing"); // 원래대로
  intro = null; // 끝
}

// ───── 벽 안내판 ─────
// 읽은 적이 있는지 (저장소가 막혀도 동작)
function boardSeen() { try { return localStorage.getItem("boardSeen_v3") === "1"; } catch (e) { return false; } }
// 안내판 본문을 데이터로 채움
function fillBoard() {
  const greens = countOf(MEMES, "🟢"); // 전시 중 수
  const body = $("board-body"); // 본문
  body.textContent = ""; // 비움
  body.append(el("p", "", "전시 작품은 밈 " + MEMES.length + "점입니다. 전시실은 신호등으로 나뉘고, 신호등은 현재 검색량을 정점, 그리고 정점 전 평소 수준과 비교한 값입니다.")); // 첫 줄
  [["🟢", "정점의 10%와 평소 수준 이상, 오르는 중이거나 막 정점을 지남"], ["🟡", "정점의 10%와 평소 수준은 넘지만 힘이 빠짐"], ["🔴", "정점의 10% 아래이거나 평소 수준 근처"]].forEach(([sig, rule]) => { const c = SIGNAL_CLASS[sig], name = HALLS[sig].name, desc = HALLS[sig].guide + " (" + rule + ")"; const p = el("p", "board-line"); p.innerHTML = dotSvg(c); p.append(el("strong", "", name), el("span", "", desc)); body.append(p); }); // 전시실 세 줄
  body.append(el("p", "", "이동은 방향키, 휠, 드래그. 감상은 Enter나 액자 클릭.")); // 조작
  body.append(el("p", "board-mission", "관람 목표: '전시 중' 밈 " + greens + "점 찾기")); // 미션
}
// 벽의 작은 판 위치에서 커지는 모양
function boardFrom() {
  const a = $("board-small").getBoundingClientRect(), b = $("board-sheet").getBoundingClientRect(); // 작은 판과 큰 판
  return "translate(" + (a.left + a.width / 2 - b.left - b.width / 2) + "px," + (a.top + a.height / 2 - b.top - b.height / 2) + "px) scale(" + Math.max(0.1, a.width / b.width) + ")"; // 겹치는 변형
}
// 안내판 확대
function openBoard() {
  fillBoard(); // 내용
  $("board").hidden = false; // 표시
  if (!reduced()) $("board-sheet").animate([{ transform: boardFrom(), opacity: 0.3 }, { transform: "none", opacity: 1 }], { duration: 600, easing: "ease-out" }); // 다가가기
  $("board-ok").focus(); // 버튼에 초점
}
// 안내판 닫고 원래 시점으로
async function closeBoard() {
  if ($("board").hidden) return; // 이미 닫힘
  try { localStorage.setItem("boardSeen_v3", "1"); } catch (e) { /* 저장 못 해도 계속 */ } // 읽음 기록
  if (!reduced() && currentRoom === null && !$("lobby").hidden) await $("board-sheet").animate([{ transform: "none" }, { transform: boardFrom(), opacity: 0.2 }], 400).finished.catch(() => {}); // 벽으로 돌아감
  $("board").hidden = true; // 숨김
  const first = document.querySelector(".door-card"); // 첫 문
  if (first && !$("lobby").hidden) first.focus(); // 키보드로 바로 고르게
}

// 액자 위의 놋쇠 그림 조명 (가는 막대 + 옅은 광선)
function lamp() {
  const box = el("span", "lamp"); // 조명 칸
  box.setAttribute("aria-hidden", "true"); // 읽어 주지 않음
  box.innerHTML = '<svg viewBox="0 0 120 24" width="120" height="24"><path d="M60 24 V12" stroke="#B8924A" stroke-width="1.5" fill="none"/><rect x="18" y="6" width="84" height="6" rx="3" fill="none" stroke="#B8924A" stroke-width="1.5"/></svg>'; // 직접 그린 조명
  box.append(el("span", "beam")); // 아래로 퍼지는 빛
  return box; // 돌려줌
}

// 액자 + 벽 명패 한 벌
function frameFor(m, color) {
  const b = el("button", "exhibit " + shapeOf(m)); // 가로/세로 액자
  b.style.setProperty("--room", color); // 방 대표색 (명패 선)
  b.setAttribute("aria-label", m.name + " 영상 보기"); // 읽어 줄 이름
  b.dataset.name = m.name; // 나중에 도장을 찍기 위한 이름표
  const art = el("span", "art"); // 액자
  const video = m.video && (m.video.type === "youtube" || m.video.type === "shorts"); // 영상인지
  art.append(picture(m), el("span", "play-hint", video ? "재생" : "보기")); // 그림과 안내
  const cap = el("span", "plaque"); // 벽 명패
  cap.append(el("span", "cap-name", m.name), signalBadge(m.signal), el("span", "cap-sum", "정점 " + String(m.metrics.peak_date).slice(0, 7).replace("-", ".") + " · 현재 " + pct(m.metrics.current_7d))); // 전시 캡션 3줄: 이름, 신호, 정점·현재
  b.append(lamp(), art, cap); // 조명, 액자, 명패
  b.onclick = () => { if (!drag.moved) openProjector(m); }; // 드래그가 아니면 영상 창
  return b; // 돌려줌
}

// 복도 안에서 관람객이 서는 가로 위치 (화면 폭의 몇 배)
const FOCUS = 0.5; // 복도 보이는 폭의 정중앙
// 이 방의 액자 목록
const frames = () => [...$("track").querySelectorAll(".exhibit")];
// 액자 가운데가 관람 위치에 오는 스크롤 값
const spotOf = (f) => f.offsetLeft + f.offsetWidth / 2 - $("corridor").clientWidth * FOCUS;
// 지금 가장 가까운 액자 번호
function nearest() {
  const s = $("corridor").scrollLeft; // 현재 스크롤
  return frames().reduce((best, f, i, all) => (Math.abs(spotOf(f) - s) < Math.abs(spotOf(all[best]) - s) ? i : best), 0); // 가장 가까운 것
}

// 지금의 액자: 가운데에 가장 가까운 것. 두 액자 사이에서 번갈아 바뀌지 않게, 새 액자가 30px 넘게 더 가까울 때만 바꿈
const HYST_PX = 30;
let activeI = 0; // 지금의 액자 번호
function active() {
  const list = frames(), s = $("corridor").scrollLeft, n = nearest(); // 액자들, 위치, 가장 가까운 것
  const gap = (i) => Math.abs(spotOf(list[i]) - s); // 가운데에서 떨어진 거리
  if (!list[activeI] || gap(activeI) - gap(n) > HYST_PX) activeI = n; // 확실히 더 가까울 때만
  return activeI;
}

// 화면 높이에 맞춰 액자 높이를 정하고 앞뒤 여백을 계산
function fit() {
  const stage = $("stage"); // 무대
  const floorH = Math.min(innerHeight * 0.22, 170); // 바닥 높이 min(22vh, 170px)
  const wainH = $("stage").querySelector(".wainscot").offsetHeight; // 허리 패널 높이
  const plaque = $("track").querySelector(".plaque"); // 명패 높이를 재기 위한 첫 명패
  const avail = stage.clientHeight - floorH - wainH - 36 - 4 - (plaque ? plaque.offsetHeight : 92) - 14; // 위 여백 36, 액자-명패 4, 여유 14를 뺀 높이
  const fh = Math.round(Math.max(150, Math.min(Math.max(200, Math.min(320, innerHeight * 0.36)), avail))); // clamp(200, 36vh, 320)을 남는 높이에 맞춤
  const narrow = window.innerWidth <= 600; // 휴대폰인지
  stage.style.setProperty("--fh", (narrow ? Math.min(fh, 300) : fh) + "px"); // 높이 적용
  const list = frames(); // 액자들
  if (!list.length) return; // 없으면 끝
  const w = $("corridor").clientWidth; // 복도 폭
  $("track").style.paddingLeft = Math.max(8, w * FOCUS - list[0].offsetWidth / 2) + "px"; // 첫 액자가 관람 위치에 오게
  const door = $("track").querySelector(".next-door"); // 끝의 문
  $("track").style.paddingRight = Math.max(24, w * (1 - FOCUS) - (door ? door.offsetWidth : 0)) + "px"; // 마지막 액자와 문이 잘리지 않게
}

// 방에 입장 (그 방의 밈만 보여 줌)
function openRoom(r) {
  currentRoom = r.name; // 지금 방 기록
  $("room").style.setProperty("--room", r.color); // 대표색
  $("room-title").textContent = r.name; // 방 이름
  $("room-desc").textContent = ROOM_INFO[r.name] || ""; // 방 뜻
  $("track").replaceChildren(...r.memes.map((m) => frameFor(m, r.color))); // 액자를 걺
  const filled = rooms().filter((x) => x.memes.length); // 작품이 있는 방
  const next = filled[(filled.findIndex((x) => x.name === r.name) + 1) % filled.length]; // 다음 방
  const door = el("button", "next-door"); // 문 모양 버튼
  door.append(el("span", "next-label", "다음 전시실"), el("span", "next-name", next.name)); // 안내 글
  door.onclick = () => { history.replaceState(null, "", "#room=" + encodeURIComponent(next.name)); route(); }; // 누르면 다음 방 (기록을 쌓지 않음)
  $("track").append(door); // 복도 끝에 둠
  $("track").append(el("span", "floor-text", r.name + " 입구")); // 시작 바닥 문구
  $("guest").innerHTML = guestSvg(); // 관람객
  $("path-guest").innerHTML = guestSvg(); // 길 위의 작은 관람객
  $("path-dots").replaceChildren(...r.memes.map((m, i) => { const d = el("i"); d.style.left = (r.memes.length > 1 ? (i / (r.memes.length - 1)) * 100 : 0) + "%"; d.title = m.name; return d; })); // 작품 위치 점
  fit(); // 크기 맞춤
  $("corridor").scrollLeft = 0; // 처음 위치
  stepIdx = null; activeI = 0; // 이동 기록 초기화
  parallax(); // 층 위치 맞춤
  if (!reduced()) $("room").animate([{ opacity: 0 }, { opacity: 1 }], 400); // 부드럽게 나타남
  updateProgress(); // 진행 표시
}

// 진행 표시, 가까운 액자 강조, 이동 버튼 상태
function updateProgress() {
  const c = $("corridor"); // 복도
  const list = frames(); // 액자들
  const total = list.length; // 작품 수
  const near = total ? active() : 0; // 지금의 액자
  list.forEach((f, i) => f.classList.toggle("near", i === near)); // 가까운 것만 밝게
  $("progress-text").textContent = (total ? near + 1 : 0) + " / " + total; // 글자
  $("path-guest").style.left = (total > 1 ? (near / (total - 1)) * 100 : 0) + "%"; // 작은 관람객 위치
  $("nav-left").disabled = c.scrollLeft <= 1; // 처음이면 왼쪽 끔
  $("nav-right").disabled = c.scrollLeft >= c.scrollWidth - c.clientWidth - 1; // 끝이면 오른쪽 끔
}
// 층마다 다른 속도로 움직임 (줄이기면 멈춤)
function parallax() {
  const s = reduced() ? 0 : $("corridor").scrollLeft; // 이동 거리
  $("layer-far").style.backgroundPositionX = -s * 0.3 + "px"; // 먼 배경
  $("layer-mid").style.backgroundPositionX = -s * 0.6 + "px"; // 벽
  $("layer-props").style.backgroundPositionX = -s * 1.3 + "px"; // 앞 소품
}
let stopTimer = 0; // 멈춤 판정 타이머
// 복도가 움직일 때: 다리를 흔들고, 멈추면 서 있기
function onWalk() {
  updateProgress(); // 진행 표시
  parallax(); // 시차
  if (reduced()) return; // 줄이기면 다리 안 흔듦
  $("guest").classList.add("walking"); // 걷기
  $("stage").classList.add("walking"); // 앞 소품 흔들림
  $("path-guest").classList.add("walking"); // 작은 관람객도
  clearTimeout(stopTimer); // 타이머 다시
  stopTimer = setTimeout(() => { $("guest").classList.remove("walking"); $("stage").classList.remove("walking"); $("path-guest").classList.remove("walking"); }, 160); // 멈춤
}

// 한 작품씩 이동 (-1 왼쪽, 1 오른쪽)
let stepIdx = null; // 방향키·버튼으로 마지막에 정한 목표 번호 (액자 수 = 끝의 문). 복도가 멈추면 잊음
function step(dir) {
  const list = frames(); // 액자들
  const c = $("corridor"); // 복도
  const at = c.scrollLeft; // 지금 위치
  let i; // 가려는 번호
  if (stepIdx != null) i = stepIdx + dir; // 연타 중이면 직전 목표에서 계산
  else if (dir > 0) { i = list.findIndex((f) => spotOf(f) > at + 2); if (i < 0) i = list.length; } // 지금 위치보다 오른쪽의 첫 액자, 없으면 문
  else { i = list.length - 1; while (i > 0 && spotOf(list[i]) >= at - 2) i -= 1; } // 지금 위치보다 왼쪽의 첫 액자
  i = Math.max(0, Math.min(list.length, i)); // 0 ~ 문
  stepIdx = i; // 기억
  const left = i >= list.length ? c.scrollWidth - c.clientWidth : spotOf(list[i]); // 문이면 끝까지, 아니면 액자 정중앙
  c.scrollTo({ left, behavior: reduced() ? "auto" : "smooth" }); // 이동
}

// 주소의 #뒤 글자를 보고 화면을 정함 (새로고침해도 같은 곳)
function route() {
  cancelDoor(); // 문이 열리는 중이었으면 정리
  const h = location.hash.slice(1); // # 뒤 글자
  closeProjector(); // 영상 창 닫기
  closeDetail(); // 상세 창 닫기
  let name = ""; // 방 이름
  try { if (h.startsWith("room=")) name = decodeURIComponent(h.slice(5)); } catch (e) { name = ""; } // 잘못된 주소 대비
  const r = rooms().find((x) => x.name === name && x.memes.length); // 작품 있는 방
  const view = r ? "room" : h ? "lobby" : "entry"; // 어느 화면
  ["entry", "lobby", "room"].forEach((id) => ($(id).hidden = id !== view)); // 해당 화면만
  $("topbar").hidden = view === "entry"; // 위 띠
  $("back-lobby").hidden = view !== "room"; // 로비로 버튼
  $("brand").textContent = r ? r.name : "밈 박물관"; // 방에서는 방 이름
  $("settings").hidden = true; // 화면이 바뀌면 설정 닫기
  $("footer").hidden = view === "room"; // 출처 줄
  document.body.dataset.view = view; // 화면 종류 표시
  $("empty-panel").hidden = true; // 안내 닫기
  if (view !== "lobby") $("board").hidden = true; // 안내판은 로비에서만
  if (r) openRoom(r); else { currentRoom = null; if (view === "lobby") renderLobby(); } // 그리기
  window.scrollTo(0, 0); // 맨 위로
}

// 영상 창을 열고 바로 재생
function openProjector(m) {
  // 내용 자리
  const box = $("proj-body");
  // 비움
  box.textContent = "";
  // 제목
  box.append(el("h3", "proj-title", m.name));
  // 대표 자료 (유튜브는 바로 재생, 구간이 있으면 그 구간만)
  const vb = videoBlock(m, true);
  // 있으면 넣음
  if (vb) box.append(vb);
  // 핵심 한 줄
  const line = el("p", "proj-line", "");
  // 정점·현재 비율·상태
  line.append(el("span", "", "정점 " + m.metrics.peak_date + " · 현재 정점의 " + pct(m.metrics.current_7d)), signalBadge(m.signal, true));
  // 마케터 한 줄과 함께 넣음
  box.append(line, el("p", "proj-marketer", marketerLine(m)));
  // 자세히 보기 버튼
  const more = el("button", "btn more", "자세히 보기");
  // 영상 창을 닫고 상세 창을 엶
  more.onclick = () => { closeProjector(); openDetail(m); };
  // 넣음
  box.append(more);
  // 창을 보임
  $("projector").hidden = false;
  // 맨 위부터
  $("projector").scrollTop = 0;
  // 닫기 버튼에 초점
  $("proj-close").focus();
}

// 영상 창 닫기
function closeProjector() {
  // 영상을 없애 소리를 멈춤
  stopMain(); // 플레이어와 반복 타이머 정리
  // 기록 비움
  player = null;
  // 내용 비움
  $("proj-body").textContent = "";
  // 숨김
  $("projector").hidden = true;
}

// (d) 카드 상세 창을 엶
function openDetail(m) {
  // 지표 묶음
  const k = m.metrics;
  // 상세 내용 자리
  const body = document.getElementById("modal-body");
  // 이전 내용을 지움
  body.textContent = "";
  // 사람이 쓴 한 줄 설명이 있으면 맨 위에 보여 줌
  if (m.one_liner) body.append(el("p", "one-liner", m.one_liner));
  // 제목
  const title = el("h3", "", m.name);
  // 창 제목으로 연결할 이름표
  title.id = "m-title";
  // 제목, 신호등(전시실 이름과 안내), 작은 수명 분류 태그를 넣음
  body.append(title, signalBadge(m.signal, true), el("p", "lifespan-tag", "수명 유형: " + m.lifespan_type)); // 수명 분류는 작게
  // 곡선에 표시할 시작일과 정점
  const marks = [{ kind: "start", label: "시작", date: k.start_date }, { kind: "peak", label: "정점", date: k.peak_date }];
  // 곡선을 담을 상자
  const curveBox = el("div", "curve-box");
  // 지금 전체 기간을 보는 중인지
  let full = false;
  // 곡선을 다시 그리는 함수
  const draw = () => curveBox.replaceChildren(curveSvg(shownCurve(m, full), 640, 220, marks));
  // 처음 그림
  draw();
  // 곡선 상자를 넣음
  body.append(curveBox);
  // 시작일이 있으면 기간 토글 버튼을 넣음
  if (k.start_date) {
    // 토글 버튼
    const tg = el("button", "btn ghost toggle", "전체 기간");
    // 누르면 전체 ↔ 시작일 근처를 바꿈
    tg.onclick = () => { full = !full; tg.textContent = full ? "시작 전후만" : "전체 기간"; draw(); };
    // 버튼을 넣음
    body.append(tg);
  }
  // 곡선 설명
  body.append(el("p", "caption", "네이버 데이터랩 검색 상대값을 주 단위로 평균한 곡선입니다." + (k.start_date ? " 기본은 시작일 30일 전부터 보여 줍니다." : "")));
  // 핵심 숫자 묶음
  const stats = el("div", "stats");
  // 보여 줄 숫자 네 가지
  [["정점일", k.peak_date], ["반감기", k.half_life_days == null ? "진행 중" : k.half_life_days + "일"], ["현재 (정점 대비)", pct(k.current_7d)], ["최근 추세", k.trend_14d == null ? "–" : "×" + Number(k.trend_14d).toFixed(2)]].forEach(([name, value]) => {
    // 칸 하나
    const s = el("div", "stat");
    // 이름과 값을 넣음
    s.append(el("span", "", name), el("strong", "", value));
    // 묶음에 붙임
    stats.append(s);
  });
  // 숫자 묶음을 넣음
  body.append(stats);
  // 마케터 한 줄 소제목
  body.append(el("h4", "", "마케팅 활용 메모"));
  // 데이터로 만든 한 줄
  body.append(el("p", "marketer", marketerLine(m)));
  // 대표 자료 상자
  const vb = videoBlock(m, true); // 상세 창에서도 바로 재생 (클릭이라 소리 가능)
  // 있으면 소제목과 함께 넣음
  if (vb) body.append(el("h4", "", "대표 자료"), vb);
  // 단어 안내 문구가 있으면 먼저 보여 줌 (표본 수, 자료 부족)
  if (m.words_note) body.append(el("p", "caption words-note", m.words_note));
  // 상위 명사가 있으면
  if (m.nouns && m.nouns.length) {
    // 소제목
    body.append(el("h4", "", (m.words_window ? "유행 기간 뉴스·블로그" : "뉴스·블로그·카페") + " 빈출 단어 10개"));
    // 칩 묶음
    const chips = el("div", "chips");
    // 단어마다 칩을 만듦
    m.nouns.forEach((n) => {
      // 칩 하나
      const c = el("span", "chip", n.word);
      // 횟수를 작게 붙임
      c.append(el("small", "", n.freq));
      // 묶음에 붙임
      chips.append(c);
    });
    // 칩 묶음을 넣음
    body.append(chips);
  }
  // 워드클라우드 그림이 있으면
  if (m.wordcloud) {
    // 그림을 만듦
    const img = el("img", "wordcloud");
    // 그림 주소
    img.src = webPath(m.wordcloud);
    // 대체 글
    img.alt = m.name + " 워드클라우드";
    // 그림을 넣음
    body.append(img);
  }
  // 웹용 댓글이 있으면
  if (m.comments && m.comments.length) {
    // 소제목
    body.append(el("h4", "", "대표 영상 댓글 · 좋아요 순"));
    // 목록
    const ul = el("ul", "comments");
    // 최대 3개까지
    m.comments.slice(0, 3).forEach((c) => {
      // 댓글 한 줄
      const li = el("li", "", c.text);
      // 좋아요 수를 붙임
      li.append(el("small", "", "좋아요 " + c.likeCount));
      // 목록에 붙임
      ul.append(li);
    });
    // 목록을 넣음
    body.append(ul);
  }
  // 한계 문구가 있으면
  if (k.note) {
    // 소제목
    body.append(el("h4", "", "자료의 한계"));
    // "; "로 나뉜 문구마다 칩을 넣음
    k.note.split("; ").forEach((t) => body.append(el("span", "warn", t)));
  }
  // 창을 보여 줌
  // 영상이 있으면 두 칸 배치: 왼쪽 영상, 오른쪽 곡선·단어·댓글
  if (vb) {
    const grid = el("div", "detail-grid"), left = el("div", "detail-left"), right = el("div", "detail-right"); // 두 칸
    const head = body.querySelector(".curve-box"); // 곡선부터가 오른쪽 내용
    while (head.nextSibling) right.append(head.nextSibling); // 곡선 뒤의 것들
    right.prepend(head); // 곡선을 맨 앞에
    vb.previousElementSibling && vb.previousElementSibling.remove(); // "대표 자료" 소제목 제거
    right.querySelectorAll("h4").forEach((h) => { if (h.textContent === "대표 자료") h.remove(); }); // 남은 소제목 제거
    left.append(vb); // 영상은 왼쪽
    grid.append(left, right); // 두 칸
    body.append(grid); // 붙임
  }
  document.getElementById("modal").hidden = false;
  // 항상 맨 위부터 보여 줌
  document.getElementById("modal").scrollTop = 0;
  // 닫기 버튼으로 초점을 옮김 (키보드 사용자용)
  document.getElementById("close-btn").focus();
}

// 상세 창을 닫음
function closeDetail() {
  // 영상이 있으면 없앰 (소리 멈춤)
  stopMain(); // 플레이어와 반복 타이머 정리
  // 플레이어 기록을 비움
  player = null;
  // 상세 창 안의 영상 상자도 비움
  document.getElementById("modal-body").textContent = "";
  // 창을 숨김
  document.getElementById("modal").hidden = true;
}

// 겹친 창이 하나라도 열려 있는지
const overlayOpen = () => ["projector", "modal", "board", "note", "cert"].some((id) => !$(id).hidden);

// ───── 움직임 줄이기 ─────
// 지금 줄이기 상태인지
const reduced = () => document.body.classList.contains("reduce");
// 상태를 화면과 버튼에 반영
function setMotion(on) {
  // 몸통에 표시
  document.body.classList.toggle("reduce", on);
  // 버튼 눌림 상태
  $("motion-btn").setAttribute("aria-pressed", String(on));
  // 버튼 글자
  $("motion-btn").textContent = "움직임 줄이기: " + (on ? "켬" : "끔");
}
// 저장해 둔 설정 읽기 (저장소가 막혀 있어도 멈추지 않음)
let saved = null;
// 읽기 시도
try { saved = localStorage.getItem("reduceMotion_v8"); } catch (e) { saved = null; }
// 저장값이 없으면 컴퓨터의 "동작 줄이기" 설정을 따름
setMotion(saved === null ? window.matchMedia("(prefers-reduced-motion: reduce)").matches : saved === "1");
// 토글 버튼
$("motion-btn").onclick = () => {
  // 반대로 바꿈
  setMotion(!reduced());
  // 설정 저장 시도
  try { localStorage.setItem("reduceMotion_v8", reduced() ? "1" : "0"); } catch (e) { /* 저장 못 해도 계속 */ }
};

// ───── 버튼과 입력 ─────
// 입장: 연출 시작
$("enter-btn").onclick = () => { sfxInit(); playIntro(); }; // 클릭으로 소리 장치를 켜고 연출 시작
// 아무 키나 누르면 연출 건너뛰기 (다른 키 동작보다 먼저)
window.addEventListener("keydown", (e) => { if (intro && intro.skip) { e.preventDefault(); e.stopImmediatePropagation(); intro.skip(); } }, true);
// 시작 화면의 관람객 그리기
$("walker").innerHTML = guestSvg().replace('<svg class="person"', '<svg class="person" x="-30" y="-110"');
// 안내판 닫기와 다시 열기
$("board-ok").onclick = closeBoard;
$("board-small").onclick = openBoard;
// 휴대폰에서는 문과 지붕이 크게 보이게 그림을 잘라 보여 줌
const cropFacade = () => $("facade").setAttribute("viewBox", window.innerWidth <= 600 ? "372 30 456 590" : "0 24 1200 590");
window.addEventListener("resize", cropFacade); cropFacade();
// 로비로 돌아가기
$("back-lobby").onclick = () => { history.replaceState(null, "", "#lobby"); route(); }; // 로비로 (기록을 쌓지 않음)
// 빈 방 안내 닫기
$("empty-close").onclick = () => ($("empty-panel").hidden = true);
// 상세 창 닫기
$("close-btn").onclick = closeDetail;
// 영상 창 닫기
$("proj-close").onclick = closeProjector;
// 창 바깥 어두운 곳을 누르면 닫음
$("modal").onclick = (e) => { if (e.target.id === "modal") closeDetail(); };
// 영상 창 바깥도 같음
$("projector").onclick = (e) => { if (e.target.id === "projector") closeProjector(); };
// 이동 버튼
$("nav-left").onclick = () => step(-1);
// 오른쪽 이동
$("nav-right").onclick = () => step(1);
// 복도가 움직이면 진행 표시 갱신
$("corridor").addEventListener("scroll", onWalk);
// 창 크기가 바뀌어도 갱신
let fitSize = [innerWidth, innerHeight]; // 마지막으로 맞춘 화면 크기
window.addEventListener("resize", () => {
  if (!currentRoom) return; // 방이 아니면 끝
  if (innerWidth === fitSize[0] && Math.abs(innerHeight - fitSize[1]) < 120) return; // 주소창이 접히는 정도면 무시
  fitSize = [innerWidth, innerHeight]; // 기록
  const keep = active(); // 보던 액자
  fit(); // 크기 다시
  const f = frames()[keep]; if (f) { $("corridor").scrollLeft = spotOf(f); } // 같은 액자 앞으로
  updateProgress(); // 진행 표시
});
// 세로 휠을 가로 이동으로 바꿈
$("stage").addEventListener("wheel", (e) => {
  // 가로 휠(트랙패드 스와이프)도 브라우저에 맡기지 않음: 뒤로 가기·페이지 스크롤 방지
  e.preventDefault();
  // 가로·세로 중 더 크게 움직인 쪽을 씀 (오른쪽·아래 = 오른쪽으로 걷기)
  const d = (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY) * (e.deltaMode === 1 ? 16 : 1);
  // 복도를 직접 움직임
  $("corridor").scrollLeft += d;
  stepIdx = null; // 직접 움직였으니 버튼의 목표 번호는 잊음
}, { passive: false });
// 방 화면의 제목 줄·진행 줄에서 가로 휠은 브라우저 뒤로 가기로 이어지지 않게 막음
$("room").addEventListener("wheel", (e) => { if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) e.preventDefault(); }, { passive: false });
// 마우스 드래그 시작 (손가락 스와이프는 브라우저가 처리)
$("corridor").addEventListener("pointerdown", (e) => {
  // 마우스 왼쪽 버튼만
  if (e.pointerType !== "mouse" || e.button !== 0) return;
  // 시작 위치 기록
  Object.assign(drag, { on: true, moved: false, x: e.clientX, left: $("corridor").scrollLeft });
});
// 드래그 중
window.addEventListener("pointermove", (e) => {
  // 드래그가 아니면 무시
  if (!drag.on) return;
  // 움직인 거리
  const dx = e.clientX - drag.x;
  // 6px 넘으면 클릭이 아님
  if (Math.abs(dx) > 6) drag.moved = true;
  // 따라 움직임
  if (drag.moved) { $("corridor").scrollLeft = drag.left - dx; stepIdx = null; } // 끄는 방향 반대로 걸음
});
// 드래그 끝 (클릭 판정 뒤에 초기화)
window.addEventListener("pointerup", () => { drag.on = false; setTimeout(() => (drag.moved = false), 0); }); // 드래그 끝 (카드 멈춤 없음)
// 키보드
document.addEventListener("keydown", (e) => {
  // Esc: 열린 창 닫기
  if (e.key === "Escape") {
    if (doorRun) { cancelDoor(); return; } // 문이 열리는 중이면 그만두고 로비에 남음
    // 수첩과 수료증
    if (!$("note").hidden) $("note").hidden = true;
    else if (!$("cert").hidden) $("cert").hidden = true;
    // 영상 창
    else if (!$("projector").hidden) closeProjector();
    // 상세 창
    else if (!$("modal").hidden) closeDetail();
    // 요약 모달
    else if (!$("board").hidden) closeBoard();
    // 빈 방 안내
    else $("empty-panel").hidden = true;
    return;
  }
  // 로비: ←→로 문 고르기, Enter로 입장
  if (!$("lobby").hidden && !overlayOpen()) {
    const doors = [...document.querySelectorAll(".door-card")]; // 문들
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") { e.preventDefault(); doorIndex = (doorIndex + (e.key === "ArrowRight" ? 1 : -1) + doors.length) % doors.length; doors[doorIndex].focus(); return; } // 좌우 이동
    if (e.key === "Enter" && document.activeElement === document.body) { doors[doorIndex].click(); return; } // 초점이 없을 때 Enter
  }
  // 복도: 초점이 버튼이 아닐 때 Enter는 가까운 액자 감상
  if (currentRoom && !overlayOpen() && e.key === "Enter" && (document.activeElement === document.body || document.activeElement === $("corridor"))) { e.preventDefault(); const f = frames()[active()]; if (f) f.click(); return; }
  // 방이 아니거나 창이 열려 있으면 방향키 무시
  if (!currentRoom || overlayOpen()) return;
  // 왼쪽·오른쪽 방향키
  if (e.key === "ArrowLeft") { e.preventDefault(); step(-1); }
  // 오른쪽
  if (e.key === "ArrowRight") { e.preventDefault(); step(1); }
});
// 출처·한계 펼치기와 접기
$("legal-btn").onclick = () => { const open = $("legal").hidden; $("legal").hidden = !open; $("legal-btn").setAttribute("aria-expanded", String(open)); }; // 누를 때마다 바꿈
// ───── 게임 요소: 도장, 수첩, 미션, 배지, 도슨트 ─────
// 저장소에서 읽기 (막혀 있거나 깨졌으면 기본값)
function load(key, fallback) { try { const v = JSON.parse(localStorage.getItem(key)); return v === null ? fallback : v; } catch (e) { return fallback; } }
// 저장소에 쓰기 (실패해도 계속)
function save(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* 저장 못 해도 계속 */ } }
const seen = new Set(load("seen_v3", []).filter((n) => MEMES.some((m) => m.name === n))); // 본 작품 이름들
let docentOn = load("docent_v3", true); // 도슨트 켬 여부
let hintsLeft = load("hint_v3", 3); // 키 안내 남은 횟수
const said = new Set(); // 이미 설명한 작품
let stampTimer = 0; // 3초 타이머
let docentTimer = 0; // 말풍선 숨김 타이머
let certPending = false; // 영상 창을 닫으면 수료증을 띄울지
const greensAll = () => MEMES.filter((m) => m.signal === "🟢"); // 전시 중인 밈
const seenIn = (list) => list.filter((m) => seen.has(m.name)).length; // 목록 중 본 수
const monthOf = (m) => String(m.metrics.peak_date).slice(0, 7).replace("-", "."); // 정점 연.월
// 금색 도장 (날짜 없음)
const stampSvg = () => '<svg class="stamp" viewBox="0 0 44 44" width="40" height="40" role="img" aria-label="관람 도장"><circle cx="22" cy="22" r="20" fill="none" stroke="#B8924A" stroke-width="2"/><circle cx="22" cy="22" r="16" fill="none" stroke="#B8924A"/><text x="22" y="26" text-anchor="middle" font-size="11" fill="#8A6A2B">관람</text></svg>';
// 금색 별 배지
const starSvg = '<svg class="star" viewBox="0 0 24 24" width="18" height="18" role="img" aria-label="관람 완료"><path d="M12 2l3 7h7l-5.500 4.500 2 7.500-6.500-4.500-6.500 4.500 2-7.500L2 9h7z" fill="none" stroke="#B8924A" stroke-width="1.800"/></svg>';

// 알림 띄우기 (움직임 줄이기면 효과 없이 바로)
function toast(text) {
  const t = el("p", "toast", text); // 알림 글
  $("toasts").append(t); // 추가
  if (!reduced()) t.animate([{ opacity: 0, transform: "translateY(-8px)" }, { opacity: 1, transform: "none" }], 250); // 부드럽게
  setTimeout(() => t.remove(), 3200); // 3.2초 뒤 제거
}
// 도슨트 말하기 (꺼져 있으면 숨김)
function say(text) {
  $("docent").hidden = !docentOn; // 켬 상태 반영
  if (!docentOn || $("docent-line").textContent === text) return; // 같은 말은 반복 안 함
  $("docent-line").textContent = text; // 대사
  clearTimeout(docentTimer); // 이전 타이머 취소
  if (window.innerWidth <= 600 && currentRoom) docentTimer = setTimeout(() => { $("docent").hidden = true; $("docent-line").textContent = ""; }, 2500); // 휴대폰은 2.5초 뒤 숨김 (화면을 가리지 않게)
  if (!reduced()) $("docent-line").animate([{ opacity: 0 }, { opacity: 1 }], 250); // 부드럽게
}
// 도슨트 버튼 모양
function drawDocentButton() {
  $("docent-btn").innerHTML = '<svg viewBox="0 0 20 18" width="16" height="14" aria-hidden="true"><path d="M2 2h16v10H9l-4 4v-4H2z" fill="none" stroke="currentColor" stroke-width="1.500"/>' + (docentOn ? "" : '<path d="M3 16L17 1" stroke="currentColor" stroke-width="1.500"/>') + "</svg> 도슨트 " + (docentOn ? "켬" : "끔"); // 말풍선 아이콘
  $("docent-btn").setAttribute("aria-pressed", String(docentOn)); // 눌림 상태
}

// 명패에 도장을 찍음
function stampPlaques() {
  frames().forEach((f) => { const p = f.querySelector(".plaque"); if (seen.has(f.dataset.name) && !p.querySelector(".stamp")) p.insertAdjacentHTML("beforeend", stampSvg()); }); // 본 작품만
}
// 로비의 미션 글과 문패 별 배지
function drawProgress() {
  const g = greensAll(), n = seenIn(g); // 초록 중 본 수
  $("mission").textContent = "관람 목표 " + n + "/" + g.length + " · 전시 중인 밈 찾기" + (n === g.length && g.length ? " · 완료" : ""); // 미션
  document.querySelectorAll(".door-card").forEach((d) => { // 문마다
    const list = MEMES.filter((m) => m.room === d.dataset.room); // 그 방의 밈
    const plate = d.querySelector(".door-plate"); // 문패
    if (list.length && seenIn(list) === list.length && !plate.querySelector(".star")) plate.insertAdjacentHTML("beforeend", starSvg); // 다 봤으면 별
  });
}
// 작품을 봤다고 기록하고 미션·배지·수료증 확인
function markSeen(m) {
  if (seen.has(m.name)) return; // 이미 봄
  seen.add(m.name); // 기록
  save("seen_v3", [...seen]); // 저장
  stampPlaques(); // 도장
  const st = frames().find((f) => f.dataset.name === m.name); // 방금 본 액자
  if (st && !reduced()) { const svg = st.querySelector(".stamp"); if (svg) svg.animate([{ transform: "rotate(-8deg) scale(1.4)", opacity: 0 }, { transform: "rotate(-8deg) scale(1)", opacity: 1 }], { duration: 200, easing: "ease-out" }); } // 찍히는 움직임
  drawProgress(); // 미션과 배지
  const g = greensAll(), room = MEMES.filter((x) => x.room === m.room); // 확인할 목록
  if (m.signal === "🟢" && seenIn(g) === g.length) toast("관람 목표 완료: 전시 중인 밈 " + g.length + "점 관람"); // 미션
  if (seenIn(room) === room.length) toast(m.room + " 전시실 관람 완료"); // 방 배지
  if (seen.size === MEMES.length) certPending = true; // 전부 봄
}
// 관람 수첩 열기
function openNote() {
  $("note-title").textContent = "관람 " + seen.size + " / " + MEMES.length; // 전체 진행
  const g = greensAll(); // 초록
  const lines = rooms().filter((r) => r.memes.length).map((r) => el("span", "tag", r.name + " " + seenIn(r.memes) + "/" + r.memes.length)); // 방별
  if (g.length && seenIn(g) === g.length) lines.push(el("span", "badge", "관람 목표 완료")); // 미션 배지
  $("note-rooms").replaceChildren(...lines); // 표시
  $("note-grid").replaceChildren(...MEMES.map((m) => { // 18칸
    const ok = seen.has(m.name); // 봤는지
    const cell = el("div", ok ? "cell" : "cell unseen"); // 칸
    const thumb = el("span", "thumb"); // 그림 자리
    if (ok) { thumb.append(picture(m)); thumb.insertAdjacentHTML("beforeend", stampSvg()); } // 썸네일과 도장
    else thumb.append(el("span", "silhouette"), el("span", "q", "?")); // 흐린 실루엣
    cell.append(thumb, el("span", "cell-name", ok ? m.name : "미관람")); // 이름
    return cell; // 돌려줌
  }));
  $("note").hidden = false; // 표시
  $("note-close").focus(); // 초점
}
// 수료증 띄우기 (데이터만 사용)
function openCert() {
  certPending = false; // 한 번만
  const longest = MEMES.filter((m) => m.metrics.half_life_days != null).sort((a, b) => b.metrics.half_life_days - a.metrics.half_life_days)[0]; // 반감기가 가장 긴 밈
  $("cert-count").textContent = "밈 " + MEMES.length + "점을 모두 관람했습니다."; // 본 수
  $("cert-line").textContent = "전시 중 " + greensAll().length + "개 · 전시 종료 " + countOf(MEMES, "🔴") + "개" + (longest ? " · 가장 오래 간 밈은 " + longest.name + "(반감기 " + longest.metrics.half_life_days + "일)" : ""); // 요약
  $("cert").hidden = false; // 표시
  $("cert-ok").focus(); // 초점
}
// 가까운 액자에 대한 대사와 키 안내
let lastNear = ""; // 직전에 가까웠던 작품
const LAST_LINE = "이 전시실의 마지막 작품입니다."; // 마지막 작품 안내
const roomLine = (n) => "작품 " + n + "점. ◀ ▶ 버튼이나 방향키로 이동합니다."; // 방 안내
function onNear() {
  const list = frames(), i = list.length ? active() : -1, f = list[i]; // 지금의 액자
  if (!f || f.dataset.name === lastNear) return; // 그대로면 끝
  lastNear = f.dataset.name; // 기억
  const m = MEMES.find((x) => x.name === lastNear); // 데이터
  document.querySelectorAll(".key-hint").forEach((k) => k.remove()); // 이전 안내 제거
  if (hintsLeft > 0 && window.innerWidth > 600) { f.querySelector(".plaque").append(el("span", "key-hint", "Enter 영상 보기")); hintsLeft -= 1; save("hint_v3", hintsLeft); } // 처음 3번만
  if (i === list.length - 1) say(LAST_LINE); // 마지막 작품
  else if ($("docent-line").textContent === LAST_LINE) { $("docent-line").textContent = roomLine(list.length); $("docent").classList.add("quiet"); } // 벗어나면 접음 (아이콘을 누르면 방 안내가 나옴)
  // 작품별 설명은 액자 앞 설명 패널이 담당 (중복 표시하지 않음)
}

// 기존 함수에 게임 요소를 덧붙임
const baseOpenRoom = openRoom, baseRoute = route, baseRender = renderLobby, baseOpen = openProjector, baseClose = closeProjector, baseProgress = updateProgress;
openRoom = (r) => { lastNear = r.memes[0] ? r.memes[0].name : ""; baseOpenRoom(r); stampPlaques(); say(roomLine(r.memes.length)); if (hintsLeft > 0 && window.innerWidth > 600 && frames()[0]) { frames()[0].querySelector(".plaque").append(el("span", "key-hint", "Enter 영상 보기")); hintsLeft -= 1; save("hint_v3", hintsLeft); } }; // 방 입장: 방 뜻 한 줄
updateProgress = () => { baseProgress(); if (currentRoom) onNear(); }; // 걸으면 대사 (맨 처음 자리로 돌아와도 갱신)
renderLobby = () => { baseRender(); drawProgress(); }; // 로비: 미션과 배지
route = () => { $("note").hidden = true; $("cert").hidden = true; baseRoute(); $("docent").hidden = !docentOn || !location.hash; if (location.hash === "#lobby") say("문 세 개가 전시실입니다. 전시 중, 폐관 예정, 전시 종료 순서입니다."); }; // 화면 전환
openProjector = (m) => { baseOpen(m); clearTimeout(stampTimer); stampTimer = setTimeout(() => { if (!$("projector").hidden) markSeen(m); }, 3000); }; // 3초 보면 도장
closeProjector = () => { clearTimeout(stampTimer); const was = !$("projector").hidden; baseClose(); if (was && certPending) openCert(); }; // 닫을 때 수료증
// 버튼 연결
$("docent-btn").onclick = () => { docentOn = !docentOn; save("docent_v3", docentOn); drawDocentButton(); $("docent").hidden = !docentOn; }; // 도슨트 켜고 끄기
$("note-btn").onclick = openNote; // 수첩 열기
$("note-close").onclick = () => ($("note").hidden = true); // 수첩 닫기
$("note").onclick = (e) => { if (e.target.id === "note") $("note").hidden = true; }; // 바깥 클릭
$("cert-ok").onclick = () => { $("cert").hidden = true; location.hash = "lobby"; }; // 로비로
$("proj-close").onclick = () => closeProjector(); // 덧붙인 동작으로 다시 연결
$("projector").onclick = (e) => { if (e.target.id === "projector") closeProjector(); }; // 바깥 클릭도
window.removeEventListener("hashchange", baseRoute); // 예전 연결 해제
window.addEventListener("hashchange", () => route()); // 새 연결
drawDocentButton(); // 버튼 모양

// ───── 액자 앞에 서면 재생 + 설명, 원근 ─────
const WAIT_MS = 800; // 이만큼 머물면 반응
let soundOn = true; // 액자 앞 영상 소리 (기본 켜짐. 브라우저가 막으면 그 영상만 음소거로 재생)
let booth = null; // 지금 액자 앞에서 재생 중인 것
let standing = null; // 지금 앞에 선 작품 이름
let standTimer = 0; // 머문 시간 타이머

// 시차 글자: 기준일에서 며칠 전/뒤인지 (음수는 전, 양수는 뒤, 0은 당일)
const lagText = (v, base) => (v === 0 ? base + " 당일" : base + " " + Math.abs(v) + "일 " + (v > 0 ? "뒤" : "전"));
// 설명을 한 줄 칩 막대로 채움 (데이터에 있는 값만)
function showInfo(m, last, ui) {
  const k = m.metrics; // 지표
  const box = $("info"); // 칩 막대
  box.textContent = ""; // 비움
  const chips = [m.room, "정점 " + monthOf(m), "현재 " + pct(k.current_7d), "반감기 " + (k.half_life_days == null ? "진행 중" : k.half_life_days + "일")]; // 기본 칩
  if (k.lag_news_days != null) chips.push("기사 최다 주: " + lagText(k.lag_news_days, "정점일")); // 뉴스 (있을 때만)
  if (k.lag_youtube_days != null) chips.push("첫 영상: " + lagText(k.lag_youtube_days, "검색 시작")); // 유튜브 (있을 때만)
  if (last) chips.push("마지막 작품"); // 마지막 작품
  chips.forEach((t, i) => box.append(el("span", i === 0 ? "chip-i room-chip" : "chip-i", t))); // 칩 붙이기
  if (ui) $("booth-ctl").replaceChildren(ui.row); // 구간 반복·처음부터는 진행 줄에 따로
  box.hidden = false; // 표시
  if (!reduced()) box.animate([{ opacity: 0 }, { opacity: 1 }], 250); // 부드럽게
  if (window.innerWidth <= 600) $("docent").hidden = true; // 좁은 화면에서는 겹치지 않게
}
// 액자 앞 재생과 설명을 모두 끝냄
function leaveBooth() {
  clearTimeout(standTimer); // 대기 취소
  standing = null; // 비움
  if (booth) { booth.ctl.destroy(); booth.layer.remove(); booth.frame.classList.remove("playing"); booth = null; } // 플레이어 제거, 썸네일 복귀
  $("info").hidden = true; // 설명 숨김
  $("info").textContent = ""; // 비움
  $("booth-ctl").textContent = ""; // 영상 조작 버튼도 치움
}
// 앞에 선 액자에 반응
function enterBooth(f) {
  const m = MEMES.find((x) => x.name === f.dataset.name); // 데이터
  const list = frames(); // 액자들
  let ui = null; // 조작 버튼
  if (isVideo(m) && !reduced()) { // 영상이고 움직임 줄이기가 꺼져 있을 때만 자동재생
    ui = playControls(); // 버튼
    const layer = el("span", "booth-layer"), target = el("span"); // 썸네일 위에 덮는 칸
    layer.append(target); // 자리
    f.querySelector(".pic").append(layer); // 액자 안에 넣음
    f.classList.add("playing"); // 조명과 금색 빛
    booth = { frame: f, layer: layer, ctl: attachPlayer(m, target, ui, { autoplay: true, mini: true, sound: () => soundOn }) }; // 재생
  }
  showInfo(m, list.indexOf(f) === list.length - 1, ui); // 설명
}
// 지금 어느 액자 앞인지 확인 (움직일 때마다)
function checkStanding() {
  if (!currentRoom || overlayOpen()) { leaveBooth(); return; } // 창이 열려 있으면 멈춤
  const list = frames(); // 액자들
  const f = list.length ? list[active()] : null; // 가운데에 가장 가까운 액자 하나
  const name = f ? f.dataset.name : null; // 앞에 선 작품
  if (name === standing) return; // 그대로면 유지
  leaveBooth(); // 이전 것은 즉시 정지
  if (!name) return; // 아무 앞도 아니면 끝
  standing = name; // 기록
  standTimer = setTimeout(() => { if (currentRoom && !overlayOpen() && f.isConnected) enterBooth(f); }, WAIT_MS); // 0.8초 머물면 반응
}

// 거리에 따라 기울기·크기·투명도를 바꿔 원근감을 줌
function depth() {
  const c = $("corridor"), list = frames(); // 복도와 액자
  if (reduced()) { list.forEach((f) => { f.style.transform = ""; f.style.opacity = ""; f.style.zIndex = ""; }); return; } // 줄이기면 평면
  const focus = c.scrollLeft + c.clientWidth * FOCUS; // 관람객이 선 곳
  const span = Math.max(400, c.clientWidth * 0.55); // 이 거리면 가장 비스듬
  list.forEach((f) => {
    const d = Math.max(-1, Math.min(1, (f.offsetLeft + f.offsetWidth / 2 - focus) / span)); // -1(왼쪽 끝)~1(오른쪽 끝)
    const far = Math.abs(d); // 멀기
    f.style.transform = ""; // 기울기·크기 변화 없음 (평면 벽)
    f.style.opacity = f.classList.contains("near") ? "1" : "0.9"; // 가장 가까운 액자만 밝게, 나머지는 한 단계 어둡게
    f.style.zIndex = String(10 - Math.round(far * 9)); // 가까울수록 앞
  });
}

// 기존 동작에 덧붙임
const progressBeforeBooth = updateProgress, openBeforeBooth = openProjector, detailBeforeBooth = openDetail, routeBeforeBooth = route, closeProjBeforeBooth = closeProjector, closeDetailBeforeBooth = closeDetail;
updateProgress = () => { progressBeforeBooth(); depth(); checkStanding(); }; // 걸을 때마다
openProjector = (m) => { leaveBooth(); openBeforeBooth(m); }; // 영사 창이 열리면 액자 재생 정지
openDetail = (m) => { leaveBooth(); detailBeforeBooth(m); }; // 상세 창도
closeProjector = () => { const was = !$("projector").hidden; closeProjBeforeBooth(); if (was && currentRoom) setTimeout(checkStanding, 0); }; // 닫으면 다시 확인
closeDetail = () => { const was = !$("modal").hidden; closeDetailBeforeBooth(); if (was && currentRoom) setTimeout(checkStanding, 0); }; // 상세 창 닫을 때
route = () => { leaveBooth(); routeBeforeBooth(); if (currentRoom) { depth(); checkStanding(); } }; // 화면이 바뀌면 정리 후 다시
// 닫기 버튼과 바깥 클릭을 새 동작으로 다시 연결
$("proj-close").onclick = () => closeProjector();
$("projector").onclick = (e) => { if (e.target.id === "projector") closeProjector(); };
$("close-btn").onclick = () => closeDetail();
$("modal").onclick = (e) => { if (e.target.id === "modal") closeDetail(); };
// 소리 켜고 끄기: 재생 중인 액자 영상에 바로 적용
$("sound-btn").onclick = () => {
  const now = booth && booth.ctl.ready ? booth.ctl.yt : null; // 재생 중인 플레이어
  if (soundOn && now && now.isMuted()) { now.unMute(); now.playVideo(); return; } // 켜짐인데 브라우저가 음소거했으면, 한 번 눌러 바로 소리를 냄
  soundOn = !soundOn; // 반대로
  $("sound-btn").textContent = soundOn ? "영상 소리 끄기" : "영상 소리 켜기"; // 글자
  $("sound-btn").setAttribute("aria-pressed", String(soundOn)); // 눌림 상태
  const yt = booth && booth.ctl.ready ? booth.ctl.yt : null; // 재생 중인 플레이어
  if (yt) { if (soundOn) { yt.unMute(); yt.playVideo(); } else yt.mute(); } // 바로 적용
  if (yt && soundOn) setTimeout(() => { if (booth && booth.ctl.yt === yt && !booth.ctl.ended && yt.getPlayerState() === 2) { yt.mute(); yt.playVideo(); } }, 700); // 브라우저가 소리 재생을 막아 멈추면 음소거로 이어서 재생
};
// 움직임 줄이기를 바꾸면 원근과 자동재생도 즉시 반영
$("motion-btn").addEventListener("click", () => { if (currentRoom) { leaveBooth(); depth(); checkStanding(); } });
// 창 크기가 바뀌면 원근 다시 계산
window.addEventListener("resize", () => { if (currentRoom) { depth(); checkStanding(); } });
// 다른 탭으로 가면 액자 재생 정지
document.addEventListener("visibilitychange", () => { if (document.hidden) leaveBooth(); else if (currentRoom) checkStanding(); });

// ───── 테마: 밝은 앤틱(기본) / 야간 ─────
const THEMES = [["antique", "낮"], ["night", "밤"]]; // 두 가지
// 테마를 바꾸고 저장
function setTheme(t) {
  document.documentElement.dataset.theme = t; // 화면에 적용
  try { localStorage.setItem("theme_v7b", t); } catch (e) { /* 저장 못 해도 계속 */ } // 저장
  document.querySelectorAll(".theme-switch button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.theme === t))); // 버튼 상태
}
// 테마 버튼 두 개씩 채움
document.querySelectorAll(".theme-switch").forEach((box) => THEMES.forEach(([key, label]) => { const b = el("button", "textbtn", label); b.dataset.theme = key; b.onclick = () => setTheme(key); box.append(b); }));
// 처음 상태 반영
setTheme(document.documentElement.dataset.theme === "night" ? "night" : "antique");
// ═════ v8: 효과음 (WebAudio로 직접 합성, 파일 없음) ═════
const sfx = { ctx: null, master: null, duck: null, white: null, on: true, vol: 1, stepTimer: 0, stepN: 0 }; // 상태
try { sfx.on = localStorage.getItem("sfx_on_v8") !== "0"; const v = parseFloat(localStorage.getItem("sfx_vol_v8")); if (isFinite(v)) sfx.vol = Math.min(1, Math.max(0, v)); } catch (e) { /* 기본값 사용 */ } // 저장값 (첫 방문: 켬)
const sfxLevel = () => (sfx.on ? 0.35 * sfx.vol : 0); // 마스터 볼륨 (최대 0.35)
// 사용자가 누른 뒤에만 소리 장치를 만들거나 깨움 (자동재생 정책)
function sfxInit() {
  if (sfx.ctx) { if (sfx.ctx.state === "suspended" && !document.hidden) sfx.ctx.resume().catch(() => {}); return; } // 이미 있으면 깨우기만
  const AC = window.AudioContext || window.webkitAudioContext; // 브라우저 소리 장치
  if (!AC) return; // 지원 안 하면 조용히
  const c = (sfx.ctx = new AC()); // 만들기
  sfx.master = c.createGain(); sfx.master.gain.value = sfxLevel(); sfx.master.connect(c.destination); // 마스터 볼륨
  sfx.duck = c.createGain(); sfx.duck.connect(sfx.master); // 공간음·발소리 묶음 (영상 소리 때 줄임)
  const w = c.createBuffer(1, c.sampleRate, c.sampleRate), wd = w.getChannelData(0); // 1초짜리 흰 잡음
  for (let i = 0; i < wd.length; i++) wd[i] = Math.random() * 2 - 1; // 무작위 값
  sfx.white = w; // 보관
  const len = c.sampleRate * 4, b = c.createBuffer(1, len, c.sampleRate), bd = b.getChannelData(0); // 4초짜리 브라운 잡음
  let last = 0; for (let i = 0; i < len; i++) { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; bd[i] = last * 3.5; } // 낮게 웅웅거리는 소리
  const src = c.createBufferSource(); src.buffer = b; src.loop = true; // 반복 재생
  const lp = c.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 300; // 300Hz 아래만
  const g = c.createGain(); g.gain.value = 0.04; // 아주 낮은 볼륨
  src.connect(lp).connect(g).connect(sfx.duck); src.start(); // 공간음 시작
  if (document.hidden) c.suspend(); // 숨겨진 탭이면 멈춤
}
// 짧은 잡음 소리 하나 (필터 종류·주파수·길이·크기)
function burst(type, freq, dur, peak, dest, at) {
  const c = sfx.ctx, t = at || c.currentTime; // 시각
  const s = c.createBufferSource(); s.buffer = sfx.white; // 잡음
  const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq; // 필터
  const g = c.createGain(); g.gain.setValueAtTime(peak, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); // 빠르게 사라짐
  s.connect(f).connect(g).connect(dest || sfx.master); s.start(t, Math.random() * 0.5, dur + 0.05); // 재생
}
// 음 하나 (파형·시작/끝 주파수·길이·크기)
function tone(type, f0, f1, dur, peak, at) {
  const c = sfx.ctx, t = at || c.currentTime; // 시각
  const o = c.createOscillator(); o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur); // 음높이 변화
  const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); // 짧은 울림
  o.connect(g).connect(sfx.master); o.start(t); o.stop(t + dur + 0.05); // 재생
}
const ready = () => sfx.ctx && sfx.on && sfx.ctx.state === "running"; // 소리를 낼 수 있는지
const sound = {
  // ① 문 삐걱: 낮은 사인파 70→110Hz + 밴드패스 잡음이 쓸려 올라감 (1.8초)
  creak(dur = 1.8) {
    if (!ready()) return; const c = sfx.ctx, t = c.currentTime; // 준비 확인
    const o = c.createOscillator(); o.type = "sine"; o.frequency.setValueAtTime(70, t); o.frequency.linearRampToValueAtTime(110, t + dur); // 낮은 음이 서서히 올라감
    const og = c.createGain(); og.gain.setValueAtTime(0.0001, t); og.gain.exponentialRampToValueAtTime(0.5, t + 0.15); og.gain.exponentialRampToValueAtTime(0.0001, t + dur); // 크기
    o.connect(og).connect(sfx.master); o.start(t); o.stop(t + dur + 0.05); // 재생
    const s = c.createBufferSource(); s.buffer = sfx.white; s.loop = true; // 잡음
    const bp = c.createBiquadFilter(); bp.type = "bandpass"; bp.Q.value = 9; bp.frequency.setValueAtTime(450, t); bp.frequency.exponentialRampToValueAtTime(1700, t + dur); // 삐걱 소리 대역이 올라감
    const ng = c.createGain(); ng.gain.setValueAtTime(0.0001, t); ng.gain.exponentialRampToValueAtTime(0.35, t + 0.3); ng.gain.exponentialRampToValueAtTime(0.0001, t + dur); // 크기
    s.connect(bp).connect(ng).connect(sfx.master); s.start(t); s.stop(t + dur + 0.05); // 재생
  },
  // ② 발소리 하나: 로우패스 잡음 40ms
  step() { if (ready()) burst("lowpass", sfx.stepN++ % 2 ? 520 : 440, 0.04, 0.9, sfx.duck); },
  // ④ 방 입장: 낮은 쿵
  thud() { if (!ready()) return; tone("sine", 95, 38, 0.45, 0.9); burst("lowpass", 180, 0.12, 0.6); },
  // ⑤ 도장: 짧은 나무 톡
  tock() { if (!ready()) return; tone("triangle", 1300, 700, 0.07, 0.5); burst("bandpass", 2200, 0.03, 0.4); },
  // ⑥ 미션·배지: 따뜻한 두 음 (523Hz, 784Hz)
  chime() { if (!ready()) return; const t = sfx.ctx.currentTime; tone("sine", 523, 523, 0.4, 0.35, t); tone("sine", 784, 784, 0.4, 0.35, t + 0.18); },
};
// 걷는 동안만 0.45초 간격으로 발소리
function sfxWalk(on) {
  if (on && !sfx.stepTimer) { sound.step(); sfx.stepTimer = setInterval(sound.step, 450); } // 시작
  if (!on && sfx.stepTimer) { clearInterval(sfx.stepTimer); sfx.stepTimer = 0; } // 멈춤
}
// 영상이 소리와 함께 나오면 공간음·발소리를 0.3초 안에 80% 줄이고, 끝나면 되돌림
function updateDuck() {
  if (!sfx.ctx) return; // 소리 장치 없음
  const loud = !$("projector").hidden || !$("modal").hidden || Boolean(booth && soundOn); // 소리 있는 영상이 나오는지
  sfx.duck.gain.setTargetAtTime(loud ? 0.2 : 1, sfx.ctx.currentTime, 0.08); // 부드럽게 줄이기/되돌리기
}
// 마스터 볼륨 반영
const applyLevel = () => { if (sfx.master) sfx.master.gain.setTargetAtTime(sfxLevel(), sfx.ctx.currentTime, 0.05); };
// 효과음 설정 버튼 글자
function drawSfx() {
  $("fx-btn").textContent = sfx.on ? "켬" : "끔"; // 글자
  $("fx-btn").setAttribute("aria-pressed", String(sfx.on)); // 눌림 상태
  $("fx-vol").value = Math.round(sfx.vol * 100); // 볼륨
}
// 기존 동작에 소리를 덧붙임
const v8 = { open: openProjector, close: closeProjector, detail: openDetail, closeD: closeDetail, room: openRoom, mark: markSeen, toast: toast, leave: leaveBooth, render: renderLobby }; // 원래 함수들
openProjector = (m) => { v8.open(m); updateDuck(); }; // 영상 창: 줄이기
closeProjector = () => { v8.close(); updateDuck(); }; // 닫으면 되돌림
openDetail = (m) => { v8.detail(m); updateDuck(); }; // 자세히 보기: 줄이기
closeDetail = () => { v8.closeD(); updateDuck(); }; // 닫으면 되돌림
openRoom = (r) => { v8.room(r); sound.thud(); }; // 방 입장: 쿵
markSeen = (m) => { const had = seen.has(m.name); v8.mark(m); if (!had) sound.tock(); }; // 처음 찍는 도장: 톡
toast = (text) => { v8.toast(text); if (/완료/.test(text)) sound.chime(); }; // 미션·배지: 차임
leaveBooth = () => { v8.leave(); updateDuck(); }; // 액자 영상이 멈추면 되돌림
// 로비 문 유리창에 그 방 대표 썸네일 3개를 흐리게
renderLobby = () => {
  v8.render(); // 원래 그리기
  document.querySelectorAll(".door-card:not(.locked)").forEach((d) => {
    const list = MEMES.filter((m) => m.room === d.dataset.room).slice(0, 3); // 앞의 3개
    const glass = el("span", "door-glass"); // 유리창
    list.forEach((m) => glass.append(picture(m))); // 썸네일
    d.querySelector(".door-frame").append(glass); // 문에 붙임
  });
};
// 방 이동·걷기에 발소리
const v8walk = onWalk; // 원래 걷기
onWalk = () => { v8walk(); if (!reduced()) sfxWalk(true); clearTimeout(sfx.walkStop); sfx.walkStop = setTimeout(() => sfxWalk(false), 200); }; // 멈추면 발소리도 멈춤
$("corridor").removeEventListener("scroll", v8walk); // 예전 연결 해제
$("corridor").addEventListener("scroll", () => onWalk()); // 새 연결
// 사용자가 처음 누르거나 키를 칠 때 소리 장치를 깨움
["pointerdown", "keydown"].forEach((ev) => document.addEventListener(ev, sfxInit, true));
// 탭이 숨겨지면 소리를 멈추고, 돌아오면 다시
document.addEventListener("visibilitychange", () => { if (!sfx.ctx) return; if (document.hidden) { sfxWalk(false); sfx.ctx.suspend(); } else sfx.ctx.resume().catch(() => {}); });
// 효과음 켬/끔
$("fx-btn").onclick = () => { sfx.on = !sfx.on; try { localStorage.setItem("sfx_on_v8", sfx.on ? "1" : "0"); } catch (e) { /* 계속 */ } applyLevel(); drawSfx(); };
// 볼륨 슬라이더
$("fx-vol").oninput = (e) => { sfx.vol = e.target.value / 100; try { localStorage.setItem("sfx_vol_v8", String(sfx.vol)); } catch (err) { /* 계속 */ } applyLevel(); };
drawSfx(); // 처음 상태
// 액자 앞 영상 소리 버튼을 누르면 줄이기 상태도 갱신
$("sound-btn").addEventListener("click", () => setTimeout(updateDuck, 0));

// ═════ v8: 설정 팝오버 ═════
// 열고 닫기
function toggleSettings(open) {
  $("settings").hidden = !open; // 표시
  $("settings-btn").setAttribute("aria-expanded", String(open)); // 상태
  if (open) $("settings").querySelector("button").focus(); // 첫 버튼에 초점
}
$("settings-btn").onclick = (e) => { e.stopPropagation(); toggleSettings($("settings").hidden); }; // 버튼
document.addEventListener("click", (e) => { if (!$("settings").hidden && !$("settings").contains(e.target)) toggleSettings(false); }); // 바깥 클릭이면 닫기
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("settings").hidden) { toggleSettings(false); $("settings-btn").focus(); } }); // Esc로 닫기
// 관람 기록 초기화 (도장·미션·안내판 읽음·키 안내)
$("reset-btn").onclick = () => {
  if (!window.confirm("관람 기록(도장·관람 목표·배지)을 지울까요?")) return; // 확인
  ["seen_v3", "hint_v3", "boardSeen_v3"].forEach((k) => { try { localStorage.removeItem(k); } catch (e) { /* 계속 */ } }); // 저장값 지우기
  seen.clear(); hintsLeft = 3; // 화면 상태도 비움
  document.querySelectorAll(".plaque .stamp, .door-plate .star").forEach((x) => x.remove()); // 도장·별 지우기
  if (!$("lobby").hidden) renderLobby(); // 로비면 다시 그림
  toggleSettings(false); // 닫기
  v8.toast("관람 기록을 지웠습니다."); // 알림 (차임 없음)
};

// ═════ v8: 경첩 문 소리 ═════
// ═════ v9: 잘린 명패 숨김, 로비 도슨트 자동 숨김 ═════
// 가장자리 페이드(40px)에 걸린 명패는 글자가 잘리므로 숨김 (액자는 그대로 보임)
function hideCutPlaques() {
  const box = $("corridor").getBoundingClientRect(); // 복도 범위
  frames().forEach((f) => {
    const p = f.querySelector(".plaque");
    p.style.translate = ""; // 원래 자리에서 다시 잼
    const r = p.getBoundingClientRect(); // 명패 위치
    const m = Math.max(0, Math.min(36, (box.width - r.width) / 2 - 8)); // 가장자리 여유 (좁은 화면은 줄임)
    const over = Math.max(0, box.left + m - r.left) - Math.max(0, r.right - (box.right - m)); // 안으로 밀 거리 (0이면 안 걸림)
    const here = f.classList.contains("near"); // 지금의 액자
    if (here && over) p.style.translate = over + "px"; // 작품 이름이 항상 보이게 안으로 밂
    p.classList.toggle("cut", !here && over !== 0); // 다른 액자는 걸치면 숨김
  });
}
const v9progress = updateProgress; // 원래 진행 표시
let cutTimer = 0; // 기울기 전환이 끝난 뒤 다시 확인
updateProgress = () => { v9progress(); hideCutPlaques(); clearTimeout(cutTimer); cutTimer = setTimeout(() => { if (currentRoom) hideCutPlaques(); }, 260); }; // 움직일 때마다 확인
// 로비 도슨트: 말풍선만 2.5초 뒤 숨기고 아이콘은 남김
let quietTimer = 0; // 숨김 타이머
function showBubble() {
  $("docent").classList.remove("quiet"); // 말풍선 보이기
  clearTimeout(quietTimer); // 이전 타이머 취소
  if (!currentRoom) quietTimer = setTimeout(() => $("docent").classList.add("quiet"), 2500); // 로비에서는 2.5초 뒤 숨김
}
const v9say = say; // 원래 말하기
say = (text) => { v9say(text); showBubble(); }; // 새 말이 나오면 보이고 시간을 다시 잼
$("docent").querySelector("svg").addEventListener("click", showBubble); // 아이콘을 누르면 다시 표시

// ═════ v10: 칩 용어 풀이, 시작 화면 시차, 로딩 막 ═════
// 칩 용어 풀이 (기존 코드·설명서의 문구를 그대로 씀)
const TIPS = [
  [/^정점/, "정점: 검색 상대값이 가장 높았던 날 (7일 평균 기준)"], // 정점
  [/^현재/, "현재: 최근 7일 평균 ÷ 정점"], // 현재
  [/^반감기/, "반감기: 정점 뒤 처음 절반 아래가 된 날까지의 일수 (진행 중 = 아직 안 내려감)"], // 반감기
  [/^기사/, "기사가 가장 많았던 주(월요일)를 검색 정점일과 비교 (6일 전까지는 정점이 든 주)"], // 뉴스
  [/^첫 영상/, "모은 유튜브 후보 중 제목에 키워드가 든 가장 이른 영상을 검색 시작일과 비교"], // 유튜브
];
// 칩 막대가 다시 그려질 때 풀이를 붙임
const v10info = showInfo;
showInfo = (m, last, ui) => {
  v10info(m, last, ui); // 원래 칩 그리기
  $("info").querySelectorAll(".chip-i").forEach((c) => {
    const t = c.classList.contains("room-chip") ? c.textContent + ": " + (ROOM_INFO[c.textContent] || "") : (TIPS.find(([re]) => re.test(c.textContent)) || [])[1]; // 해당 풀이
    if (!t) return; // 풀이가 없으면 그대로
    c.dataset.tip = t; // 화면 풀이
    c.setAttribute("aria-label", c.textContent + ". " + t); // 화면 읽기용
    c.tabIndex = 0; // 키보드로도 풀이를 볼 수 있게
  });
};
// 시작 화면 마우스 시차는 삭제함 (장식 움직임)
// 썸네일 미리 받기 (나중에 액자가 깨져 보이지 않게, 실패하면 기존 글자 포스터가 대신함). 첫 화면을 늦추지 않게 페이지가 다 뜬 뒤 1.5초 후에
const preloadThumbs = () => MEMES.forEach((m) => { const v = m.video || {}; if (v.type === "youtube" || v.type === "shorts") new Image().src = "https://i.ytimg.com/vi/" + v.video_id_or_file + "/maxresdefault.jpg"; else if (v.type === "image") new Image().src = webPath(v.video_id_or_file); });
if (document.readyState === "complete") setTimeout(preloadThumbs, 1500); else window.addEventListener("load", () => setTimeout(preloadThumbs, 1500)); // 첫 화면이 다 뜬 뒤
// 로딩 막: 글꼴이 준비되거나 0.3초가 지나면 걷음 (둘 중 먼저)
// (로딩 막은 삭제함)
// 도슨트 아이콘은 Enter·스페이스로도 다시 보기
$("docent").querySelector("svg").addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); showBubble(); } });

// ═════ v11: 액자 영상이 실제로 재생되기 전까지는 썸네일을 보여 줌 ═════
const v11enter = enterBooth; // 원래 액자 재생
enterBooth = (f) => {
  v11enter(f); // 플레이어 만들기 (재생 방식은 그대로)
  const mine = booth; // 이번에 만든 것
  if (!mine) return; // 영상이 아니면 끝 (썸네일·글자 포스터 그대로)
  const watch = setInterval(() => { // 0.1초마다 재생이 시작됐는지 확인
    if (booth !== mine) { clearInterval(watch); return; } // 액자를 벗어났으면 그만
    const yt = mine.ctl.yt; // 플레이어
    if (yt && yt.getPlayerState && yt.getPlayerState() === 1) { clearInterval(watch); setTimeout(() => mine.layer.classList.add("on"), 250); } // 재생되면 썸네일 위로 부드럽게
  }, 100);
};

// ═════ 복도는 손을 뗀 자리에 그대로 둠 (자동 맞춤 없음) ═════
let idleTimer = 0; // 복도가 멈췄는지 보는 타이머
$("corridor").addEventListener("scroll", () => { clearTimeout(idleTimer); idleTimer = setTimeout(() => (stepIdx = null), 200); }); // 멈추면 버튼의 목표 번호를 잊음
$("corridor").addEventListener("touchstart", () => (stepIdx = null), { passive: true }); // 손가락으로 만지면 바로 잊음

// 범례를 한 번 채움
$("legend").replaceChildren(...Object.keys(SIGNAL_TEXT).map(signalBadge));
// 새로고침 때 브라우저가 예전 스크롤 위치를 되살리지 않게 (화면 위가 잘려 보이는 것 방지)
if ("scrollRestoration" in history) history.scrollRestoration = "manual";
// 첫 화면 결정
route();
