# Codex Session Cleanup

macOS에서 로컬 Codex 대화를 검색하고, 선택한 대화의 파일과 앱 목록 항목을 함께 정리하는 비공식 CLI입니다. 프로젝트 파일과 원격 대화는 유지됩니다.

## 빠른 시작

npm이 포함된 **Node.js 24 이상**을 권장합니다. 22.x는 22.18부터 지원합니다.
저장소를 내려받은 뒤 프로젝트 폴더에서 실행하세요.

```sh
npx . --all --dry-run
npx .
```

첫 명령은 전체 대상을 미리 보여줍니다. 두 번째 명령은 선택 화면을 엽니다.
npm에 게시된 후에는 어느 폴더에서든 `npx codex-session-cleanup`으로 실행할 수 있습니다.

<kbd>↑↓</kbd> 이동  <kbd>Space</kbd> 선택  <kbd>/</kbd> 검색  <kbd>A</kbd> 검색 결과 전체 선택 또는 해제  <kbd>Enter</kbd> 검토  <kbd>Q</kbd> 취소

| 옵션 | 동작 |
| --- | --- |
| `--list` | 제목, 프로젝트 경로, 세션 ID 조회 |
| `--id <UUID>` | 지정한 세션 선택. 여러 번 사용 가능 |
| `--older-than 30d` | 마지막 변경 후 30일이 지난 세션 선택 |
| `--all` | 보관된 대화와 목록에만 남은 항목까지 전체 선택 |
| `--dry-run` | 변경 없이 미리보기. 선택 조건을 생략하면 전체 대상 |
| `--lang <코드>` | 시스템 언어 대신 `ko`, `en`, `ja`, `zh`, `zh-Hant` 중 선택 |

## 정리하기 전에

1. **대상을 확인하세요.** 검색을 바꿔도 선택은 유지됩니다. 정리한 대화는 로컬에서 이어갈 수 없으며 관련 입력 기록, 대기 메시지, 목표와 앱 목록의 참조도 사라집니다.
2. **작업을 저장하고 Codex, ChatGPT, 관련 CLI를 종료하세요.** 별도 터미널에서 `y`를 입력해야 변경이 시작됩니다. 완료 후 앱을 다시 열어 고정, 프로젝트, 최근 목록을 확인하세요.
3. **확인 전에는 휴지통을 비우지 마세요.** 세션 파일과 변경 전 DB 및 색인 전체가 `~/.Trash/Codex-Session-Cleanup-…/`에 남습니다. 다른 대화의 민감한 정보도 들어 있을 수 있습니다. 작업이 중단되면 앱을 닫은 채 `manifest.json`을 확인하세요. 이전 DB로 덮어쓰면 새 대화가 사라질 수 있습니다.

기본 데이터 경로는 `~/.codex`이며 `CODEX_HOME`으로 변경할 수 있습니다. Codex 내부 저장 형식에 의존하므로 지원하지 않는 구조에서는 정리가 중단될 수 있습니다.

<details>
<summary>English</summary>

Search and remove local Codex sessions and their app list entries on macOS. Project files and remote chats stay in place. This is an unofficial tool.

Use Node.js 24+ or 22.x from 22.18 with npm. In the project folder, preview with `npx . --lang en --all --dry-run`, then run `npx . --lang en`. Use **Space** to select, <kbd>/</kbd> to search, **A** to toggle all matches and **Enter** to review. Selections persist across searches. `--all` includes archived chats.

Quit Codex, ChatGPT and related CLI processes before confirming with `y` in a separate terminal. Selected chats can no longer be resumed locally. Their history, queued messages and goals are removed. Reopen the app to check its lists. Session files and full backups of affected databases and indexes remain in the Trash and may contain sensitive data. Check `manifest.json` before restoring anything.

</details>

<details>
<summary>日本語</summary>

macOS でローカルの Codex セッションとアプリの一覧項目を整理する非公式 CLI です。プロジェクトのファイルとリモートの会話は保持されます。

npm を含む Node.js 24 以降、または 22.x の 22.18 以降が必要です。プロジェクトのフォルダで `npx . --lang ja --all --dry-run` を実行して対象を確認し、`npx . --lang ja` で選択画面を開きます。**Space** で選択、<kbd>/</kbd> で検索、**A** で検索結果を一括選択または解除、**Enter** で確認します。検索を変えても選択は保持されます。`--all` はアーカイブ済みの会話も含みます。

Codex、ChatGPT、関連する CLI を終了し、別のターミナルで `y` を入力します。選択した会話はローカルで再開できなくなり、履歴、送信待ちのメッセージ、目標も削除されます。アプリを開き直して一覧を確認してください。ゴミ箱にはセッションファイルと変更前のデータベースや索引の完全なバックアップが残ります。機密情報を含む場合があります。復元前に `manifest.json` を確認してください。

</details>

<details>
<summary>简体中文 / 繁體中文</summary>

这款非官方命令行工具可在 macOS 上清理本地 Codex 会话及其在应用列表中的条目。项目文件和远程会话会保留。

需要带 npm 的 Node.js 24 或更高版本，也支持 22.x 中的 22.18 及以上版本。在项目目录运行 `npx . --lang zh --all --dry-run` 预览，再用 `npx . --lang zh` 打开选择界面。繁體中文請使用 `--lang zh-Hant`。按 **Space** 选择，按 <kbd>/</kbd> 搜索，按 **A** 全选或取消全选搜索结果，按 **Enter** 核对。更换搜索条件后仍会保留已选项目。`--all` 包含已归档的会话。

退出 Codex、ChatGPT 和相关命令行程序，在独立终端输入 `y` 确认。清理后无法在本地继续所选对话，相关历史记录、待发送消息和目标也会移除。重新打开应用检查列表。废纸篓中保留会话文件及相关数据库和索引的完整备份，其中可能包含敏感信息。恢复前请检查 `manifest.json`。

</details>

## 개발

`src/cli.ts`가 명령을 처리합니다. `ui/`는 터미널 입출력, `sessions/`는 조회와 정리 절차, `storage/`는 파일과 SQLite 접근, `i18n/`은 언어 선택과 번역을 담당합니다.

`npm ci`로 개발 도구를 설치하고 `npm test`로 빌드와 테스트를 실행합니다. 테스트는 임시 폴더의 가상 세션을 사용합니다.
