<h1 align="center">Codex Session Cleanup</h1>

<p align="center">macOS에서 Codex 대화를 선택하거나 한꺼번에 삭제하고 앱 목록까지 정리하세요.</p>

<p align="center">
  <a href="#한국어">한국어</a> &nbsp;&nbsp;
  <a href="#english">English</a> &nbsp;&nbsp;
  <a href="#日本語">日本語</a> &nbsp;&nbsp;
  <a href="#中文">中文</a>
</p>

<p align="center">
  macOS &nbsp; / &nbsp; Node.js <code>^22.18.0 || &gt;=24</code> &nbsp; / &nbsp;
  <a href="https://www.npmjs.com/package/codex-session-cleanup">npm</a> &nbsp; / &nbsp;
  <a href="https://github.com/Package-KR/CSC/releases">Releases</a> &nbsp; / &nbsp;
  <a href="https://github.com/Package-KR/CSC/blob/main/LICENSE">MIT</a>
</p>

```sh
npx codex-session-cleanup
```

## 한국어

이 비공식 CLI는 기본적으로 `~/.codex`에서 로컬 대화를 찾습니다. `CODEX_HOME`을 지정했다면 해당 경로를 사용합니다.

1. 작업을 저장하고 Codex, ChatGPT, Codex CLI를 종료한 뒤 별도 터미널에서 위 명령을 실행하세요.
2. <kbd>↑</kbd> <kbd>↓</kbd>로 이동하고 <kbd>Space</kbd>로 대화를 고르세요. <kbd>A</kbd>를 누르면 보관된 대화까지 모두 선택하거나 선택을 해제합니다.
3. <kbd>Enter</kbd>로 대상을 확인한 뒤 삭제 방식을 고르세요. <kbd>Q</kbd>로 취소할 수 있습니다.

| 삭제 방식 | 입력 | 처리 결과 |
| --- | --- | --- |
| **휴지통으로 이동** (기본) | `1` 또는 `Enter` → `y` | 세션 파일과 변경 전 데이터베이스 및 색인의 백업을 휴지통에 보관합니다. |
| **영구 삭제** | `2` → `DELETE` | 검증 후 세션 파일과 이번 작업의 임시 백업을 삭제합니다. **되돌릴 수 없습니다.** |

두 방식 모두 선택한 대화의 로컬 이력, 대기 메시지, 연결된 목표와 앱 목록 항목을 지웁니다. 프로젝트 파일, 원격 대화, 내부 검토와 하위 에이전트 기록, 기존 휴지통 백업은 유지합니다.

완료 후 Codex를 다시 열어 고정, 프로젝트, 최근 목록을 확인하세요. 백업에는 다른 대화도 포함될 수 있습니다. 복구 전 `manifest.json`을 확인하세요. 이전 데이터베이스로 덮어쓰면 새 대화가 사라질 수 있습니다.

## English

This unofficial macOS CLI removes local Codex chats and their app entries. Save your work, quit Codex, ChatGPT and the Codex CLI, then run `npx codex-session-cleanup` in a separate terminal.

Use **↑ ↓** to move, **Space** to select chats, or **A** to toggle all, including archived chats. Press **Enter** to review or **Q** to cancel.

- **Move to Trash** (default) — Press `1` or `Enter`, then `y`. The Trash keeps session files and backups of affected databases and indexes.
- **Delete permanently** — Press `2`, then type `DELETE`. After verification, the tool deletes the files and temporary backups from this run. **This cannot be undone.**

Both methods remove the selected chats’ local history, queued messages, linked goals and list entries. Project files, remote chats, internal reviews, subagent records and previous backups stay intact.

Reopen Codex to check the lists. Backups may contain other chats. Check `manifest.json` before restoring. Replacing a database with an older copy can erase newer chats.

## 日本語

macOS で Codex のローカル会話とアプリの一覧項目を整理する非公式 CLI です。作業を保存して Codex、ChatGPT、Codex CLI を終了し、別のターミナルで `npx codex-session-cleanup` を実行します。

**↑ ↓** で移動し、**Space** で個別に選択します。**A** でアーカイブ済みを含む全選択を切り替えます。**Enter** で確認、**Q** で中止します。

- **ゴミ箱に移動**（初期設定）— `1` または `Enter` の後に `y` を入力します。セッションファイルと変更前のデータベースや索引のバックアップをゴミ箱に残します。
- **完全に削除** — `2` の後に `DELETE` を入力します。検証後にファイルと今回の一時バックアップを削除します。**元に戻せません。**

どちらも選択した会話のローカル履歴、送信待ちのメッセージ、関連する目標と一覧項目を削除します。プロジェクトファイル、リモートの会話、内部レビュー、サブエージェントの記録、過去のバックアップは保持します。

Codex を再起動して一覧を確認してください。バックアップには他の会話が含まれる場合があります。古いデータベースで上書きすると新しい会話が失われるため、復元前に `manifest.json` を確認してください。

## 中文

这款非官方 macOS 工具可以清理 Codex 本地会话及其在应用列表中的条目。请先保存工作并退出 Codex、ChatGPT 和 Codex CLI，然后在独立终端中运行 `npx codex-session-cleanup`。

按 **↑ ↓** 移动，按 **Space** 逐个选择，按 **A** 全选或取消全选（含已归档会话）。按 **Enter** 核对，按 **Q** 取消。

- **移入废纸篓**（默认）— 按 `1` 或 `Enter`，再输入 `y`。会话文件和修改前的数据库及索引备份将保留在废纸篓中。
- **永久删除** — 按 `2`，再输入 `DELETE`。验证后会删除会话文件和本次操作的临时备份。**此操作无法撤销。**

两种方式都会移除所选会话的本地历史记录、待发送消息、关联目标和列表条目。项目文件、远程会话、内部审核、子智能体记录和旧备份均会保留。

请重新打开 Codex 检查列表。备份可能包含其他会话。用旧数据库覆盖当前数据库可能导致新会话丢失，恢复前请检查 `manifest.json`。

---

<details>
<summary>개발 및 테스트</summary>

`npm ci`로 개발 도구를 설치하고 `npm test`로 빌드와 테스트를 실행합니다. 테스트는 임시 폴더의 가상 세션을 사용합니다.

로컬 코드를 미리 보려면 저장소 루트에서 `npx . --all --dry-run`을 실행하세요. 실제 정리는 `npx .`으로 시작합니다.

</details>
