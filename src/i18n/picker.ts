import { language } from './locale.ts';

import type { Language } from './locale.ts';

const ko = {
  active: '일반 대화', short: '일반', archived: '보관함', switchTab: '목록 전환',
  project: '프로젝트명', missing: '프로젝트 없음', recent: '최근 활동', empty: '이 목록에 대화가 없습니다.',
  today: '오늘', yesterday: '어제', count: (n: number) => `${n}개`, selected: (n: number) => `${n}개 선택`,
  move: '이동', toggle: '선택', uncheck: '선택 해제',
  all: (tab: string, clear: boolean) => tab + (clear ? ' 전체 해제' : ' 전체 선택'),
  review: '삭제 검토', back: '이전 화면', cancel: '종료', tty: '세션을 선택하려면 터미널에서 실행하세요.',
};

const labels: Record<Language, typeof ko> = {
  ko,
  en: {
    active: 'Chats', short: 'Chats', archived: 'Archive', switchTab: 'Switch tabs',
    project: 'Project', missing: 'No project', recent: 'Last active', empty: 'No chats in this tab.',
    today: 'Today', yesterday: 'Yesterday', count: n => n === 1 ? '1 chat' : `${n} chats`, selected: n => `${n} selected`,
    move: 'Move', toggle: 'Select', uncheck: 'Deselect',
    all: (tab, clear) => (clear ? 'Deselect all' : 'Select all') + ' (' + tab + ')',
    review: 'Review deletion', back: 'Back', cancel: 'Quit', tty: 'Run in a terminal to select sessions.',
  },
  ja: {
    active: '通常', short: '通常', archived: 'アーカイブ', switchTab: 'タブ切替',
    project: 'プロジェクト名', missing: 'プロジェクトなし', recent: '最終更新', empty: 'このタブに会話はありません。',
    today: '今日', yesterday: '昨日', count: n => `${n}件`, selected: n => `${n}件選択中`,
    move: '移動', toggle: '選択', uncheck: '選択解除',
    all: (tab, clear) => tab + (clear ? 'の選択を解除' : 'を全選択'),
    review: '削除の確認', back: '戻る', cancel: '終了', tty: 'セッションを選択するにはターミナルで実行してください。',
  },
  zh: {
    active: '普通会话', short: '普通', archived: '已归档', switchTab: '切换标签页',
    project: '项目名称', missing: '无项目', recent: '最近活动', empty: '此标签页中没有会话。',
    today: '今天', yesterday: '昨天', count: n => `${n} 个`, selected: n => `已选 ${n} 个`,
    move: '移动', toggle: '选择', uncheck: '取消选择',
    all: (tab, clear) => (clear ? '取消全选' : '全选') + tab + '会话',
    review: '核对删除项', back: '返回', cancel: '退出', tty: '请在终端中运行以选择会话。',
  },
  'zh-Hant': {
    active: '一般對話', short: '一般', archived: '已封存', switchTab: '切換分頁',
    project: '專案名稱', missing: '無專案', recent: '最近活動', empty: '此分頁中沒有對話。',
    today: '今天', yesterday: '昨天', count: n => `${n} 個`, selected: n => `已選 ${n} 個`,
    move: '移動', toggle: '選取', uncheck: '取消選取',
    all: (tab, clear) => (clear ? '取消全選' : '全選') + tab + '對話',
    review: '確認刪除項目', back: '返回', cancel: '結束', tty: '請在終端機中執行以選取對話。',
  },
};

// 선택 화면의 언어별 문구 조회
export function pickerText() {
  return labels[language()];
}
