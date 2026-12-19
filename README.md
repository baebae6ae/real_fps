# 헥사 스트라이크 HEXA STRIKE

폰 카메라로 비친 **진짜 사람**을 쏘는 SF 슈팅 게임. 브라우저에서 바로 실행되고, 앱 설치가 필요 없습니다.

**▶ 플레이: https://baebae6ae.github.io/real_fps/**

카메라 화면에서 사람의 몸(머리·몸통·팔다리)을 실시간으로 인식해서 판정합니다. 인식은 기기 안에서만 처리하고, 영상은 어디에도 전송하지 않습니다.

## 게임 모드

| 모드 | 필요한 것 | 설명 |
|---|---|---|
| **1:1 대전** | 폰 2대 | 서로 카메라로 상대를 쏩니다. 체력 500, 3판 2선승, 라운드당 90초 |
| **원폰 모드** | 폰 1대 | 친구를 표적으로 60초 동안 데미지를 최대한 넣는 타임어택 |
| **이형체 훈련** | 폰 1대 (PC 가능) | 혼자 하는 AR 웨이브 슈팅. 3웨이브 뒤 보스. 자이로나 스틱으로 시점 이동 |

### 무기 (타이틀에서 선택)

| 무기 | 특징 | 데미지 (몸 / 머리) | 탄창 · 재장전 |
|---|---|---|---|
| **HX-02 돌격소총** | 누르고 있으면 빠르게 연사. 홀로그램 조준경 | 25 / 50 | 30발 · 1.35초 |
| **LX-09 저격소총** | 약 1초마다 한 발씩 쏘는 충전식 빔. AIM을 누르면 스코프가 열리고 탄이 퍼지지 않음 | 90 / 180 | 5발 · 1.6초 |

### 조작

- **FIRE**: 누르고 있으면 연사. 탄창을 다 쓰면 자동으로 재장전
- **RELOAD**: 언제든 탄창 교체 (PC는 R 키). 재장전 중에는 쏠 수 없음. 대전에서는 상대의 재장전이 화면에 표시됨
- **AIM**: 줌인. 탄이 덜 퍼짐
- **LIMIT**: 명중시킬수록 게이지가 찹니다. 가득 차면 리미트 해제(데미지 2배, 탄약 무한, 연사 속도 증가)
- **BARRIER** (대전 전용): 2.5초 동안 모든 피격을 막는 위상 방벽. 재사용 대기 12초
- 판정: 몸통·팔다리 25, **머리 50**. 리미트 해제 중에는 2배

### 1:1 대전 하는 법

1. 두 사람 모두 같은 주소로 접속한 뒤 **1:1 대전**을 누릅니다.
2. 한 명이 **방 만들기**를 누르면 4자리 코드가 나옵니다.
3. 다른 한 명이 그 코드를 입력하고 **참가**를 누릅니다.
4. 방을 만든 사람이 **대전 시작**을 누릅니다.

> 두 폰은 WebRTC로 직접 연결됩니다. 처음 연결할 때만 무료 PeerJS 서버(0.peerjs.com)를 거칩니다.
> 연결이 잘 안 되면 두 폰을 **같은 Wi-Fi**에 연결해 보세요.

## 실행 / 배포 (무료)

카메라는 **HTTPS** 주소에서만 켜집니다. GitHub Pages가 무료로 HTTPS를 제공합니다.

### GitHub Pages로 배포

1. GitHub 저장소에서 **Settings → Pages**로 이동
2. **Build and deployment**의 Source를 `Deploy from a branch`로 선택
3. Branch에서 `gh-pages`(또는 이 코드가 있는 브랜치)와 `/ (root)`를 고르고 **Save**
4. 1~2분 뒤 `https://<아이디>.github.io/real_fps/` 주소가 생깁니다. 이 링크를 친구에게 보내면 됩니다.

### 앱처럼 쓰기

- iPhone(Safari): 공유 버튼 → **홈 화면에 추가**
- Android(Chrome): 메뉴 → **홈 화면에 추가**

추가하면 주소창 없는 전체화면으로 실행됩니다.

### 내 컴퓨터에서 테스트

```bash
python3 -m http.server 8000
# 브라우저에서 http://localhost:8000
```

`localhost`에서는 HTTPS가 아니어도 카메라가 켜집니다. 폰으로 테스트하려면 GitHub Pages처럼 HTTPS 주소가 필요합니다.

## 구조

```
index.html            화면 구성 (타이틀, 플레이 방법, 로비, HUD, 결과)
css/style.css         SF 스타일 UI
js/main.js            게임 루프, 모드, 판정, 이펙트, HUD
js/gun.js             1인칭 무기 (three.js 3D 소총·저격총·손, 실사 재질·그림자·카메라 조명, 재장전 연출)
js/gun2d.js           WebGL이 안 될 때 쓰는 2D 권총 (img/gun.svg)
js/audio.js           효과음·BGM (WebAudio로 실시간 합성)
js/pose.js            사람 몸 인식 (MediaPipe Pose Landmarker)
js/net.js             1:1 P2P 연결 (PeerJS / WebRTC)
lib/                  MediaPipe Tasks Vision 0.10.21, PeerJS 1.5.5, three.js r170, 포즈 모델
```

## 주의

- 장난감 게임입니다. 실제 사람을 향해 위험한 물건을 겨누지 마세요.
- 밝은 곳에서 상대의 상반신이 화면에 들어올 때 인식이 잘 됩니다.
- 오래된 폰에서는 인식이 느릴 수 있습니다.

## 라이선스 고지

- MediaPipe Tasks Vision / Pose Landmarker 모델: Apache License 2.0 (Google)
- PeerJS: MIT License (`lib/peerjs.LICENSE`)
- three.js: MIT License (`lib/three/LICENSE`)
