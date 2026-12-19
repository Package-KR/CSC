# Codex Session Cleanup

macOS에서 선택한 Codex 대화 또는 전체 대화를 삭제하고 앱 목록에서도 정리하는 비공식 CLI입니다.

## 실행

Node.js 24 이상을 권장합니다. 22.x는 22.18부터 지원합니다. 별도의 macOS 터미널에서 실행하세요.

```sh
npx codex-session-cleanup
```

- **선택 삭제** — <kbd>↑</kbd> <kbd>↓</kbd>로 이동하고 <kbd>Space</kbd>로 삭제할 대화를 고릅니다.
- **전체 삭제** — <kbd>A</kbd>로 보관된 대화까지 모두 선택합니다. 다시 누르면 전체 선택이 해제됩니다.

<kbd>Enter</kbd>로 대상을 확인한 뒤 `y`를 입력하면 삭제합니다. 선택 화면에서 <kbd>Q</kbd>로 취소할 수 있습니다.
Codex의 내부 검토와 하위 에이전트 기록은 목록과 삭제 대상에서 제외합니다.

## 정리하기 전에

1. **대상을 확인하세요.** 정리한 대화는 로컬에서 이어갈 수 없으며 관련 입력 기록, 대기 메시지, 목표와 앱 목록의 참조도 사라집니다.
2. **작업을 저장하고 Codex, ChatGPT, 관련 CLI를 종료하세요.** 별도 터미널에서 `y`를 입력해야 변경이 시작됩니다. 완료 후 앱을 다시 열어 고정, 프로젝트, 최근 목록을 확인하세요.
3. **확인 전에는 휴지통을 비우지 마세요.** 세션 파일과 변경 전 DB 및 색인 전체가 `~/.Trash/Codex-Session-Cleanup-…/`에 남습니다. 다른 대화의 민감한 정보도 들어 있을 수 있습니다. 작업이 중단되면 앱을 닫은 채 `manifest.json`을 확인하세요. 이전 DB로 덮어쓰면 새 대화가 사라질 수 있습니다.

기본 데이터 경로는 `~/.codex`이며 `CODEX_HOME`으로 변경할 수 있습니다. Codex 내부 저장 형식에 의존하므로 지원하지 않는 구조에서는 정리가 중단될 수 있습니다.

<details>
<summary>English</summary>

Remove selected or all local Codex chats and their app entries on macOS. Project files and remote chats stay in place. This is an unofficial tool.

Run `npx codex-session-cleanup` in Terminal with Node.js 24+ or 22.x from 22.18. Use **Space** to select chats or **A** to select all, including archived chats. Press **Enter** to review or **Q** to cancel. Internal reviews and subagent sessions are excluded.

Quit Codex, ChatGPT and related CLI processes before confirming with `y` in a separate terminal. Selected chats can no longer be resumed locally. Their history, queued messages and goals are removed. Reopen the app to check its lists. Session files and full backups of affected databases and indexes remain in the Trash and may contain sensitive data. Check `manifest.json` before restoring anything.

</details>

<details>
<summary>日本語</summary>

macOS でローカルの Codex セッションとアプリの一覧項目を整理する非公式 CLI です。プロジェクトのファイルとリモートの会話は保持されます。

Node.js 24 以降、または 22.18 以降の 22.x で、ターミナルから `npx codex-session-cleanup` を実行します。**Space** で個別に選択し、**A** でアーカイブ済みの会話も含めて全選択します。**Enter** で確認、**Q** で中止します。内部レビューとサブエージェントの記録は対象外です。

Codex、ChatGPT、関連する CLI を終了し、別のターミナルで `y` を入力します。選択した会話はローカルで再開できなくなり、履歴、送信待ちのメッセージ、目標も削除されます。アプリを開き直して一覧を確認してください。ゴミ箱にはセッションファイルと変更前のデータベースや索引の完全なバックアップが残ります。機密情報を含む場合があります。復元前に `manifest.json` を確認してください。

</details>

<details>
<summary>简体中文 / 繁體中文</summary>

这款非官方命令行工具可在 macOS 上清理本地 Codex 会话及其在应用列表中的条目。项目文件和远程会话会保留。

请使用 Node.js 24 及以上版本，或 22.18 及以上的 22.x 版本，在终端运行 `npx codex-session-cleanup`。按 **Space** 逐个选择会话，或按 **A** 全选（含已归档会话）。按 **Enter** 核对，按 **Q** 取消。内部审核和子智能体记录不在清理范围内。

退出 Codex、ChatGPT 和相关命令行程序，在独立终端输入 `y` 确认。清理后无法在本地继续所选对话，相关历史记录、待发送消息和目标也会移除。重新打开应用检查列表。废纸篓中保留会话文件及相关数据库和索引的完整备份，其中可能包含敏感信息。恢复前请检查 `manifest.json`。

</details>

## 개발

`src/cli.ts`가 명령을 처리합니다. `ui/`는 터미널 입출력, `sessions/`는 조회와 정리 절차, `storage/`는 파일과 SQLite 접근, `i18n/`은 언어 선택과 번역을 담당합니다.

`npm ci`로 개발 도구를 설치하고 `npm test`로 빌드와 테스트를 실행합니다. 테스트는 임시 폴더의 가상 세션을 사용합니다.
