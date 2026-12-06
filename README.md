# 스위치온 28일 체크리스트

휴대폰에서 쓰는 간단한 웹앱. HTML·CSS·순수 JavaScript만 사용.

## 맥에서 미리 보기

터미널에서 이 폴더로 이동한 뒤:

```bash
python3 -m http.server 8765
```

브라우저에서 http://localhost:8765 을 엽니다. 끝낼 때는 터미널에서 `Ctrl + C`.
(`index.html`을 더블클릭해서 열면 rules.json을 못 읽어서 동작하지 않습니다.)

## 휴대폰에 올리기 (GitHub Pages, 무료)

1. github.com에서 새 저장소(repository)를 만듭니다. 예: `switchon`. Public으로.
2. 이 폴더를 그 저장소에 올립니다(push).
3. 저장소의 Settings → Pages → Branch를 `main`, 폴더 `/ (root)`로 두고 Save.
4. 1~2분 뒤 `https://<내 아이디>.github.io/switchon/` 주소가 생깁니다.
5. 휴대폰 사파리로 그 주소를 열고 공유 버튼 → "홈 화면에 추가".

## 규칙 바꾸기

`rules.json`만 고치면 됩니다. 코드는 고치지 않아도 됩니다.

## 기록

기록은 그 기기의 브라우저에만 저장됩니다. 설정 → 기록 내보내기/불러오기로 옮깁니다.
