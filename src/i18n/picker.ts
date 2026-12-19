import { language } from './locale.ts';

import type { Language } from './locale.ts';

interface PickerText {
  selected: (count: number) => string;
  total: (count: number) => string;
  hidden: (count: number) => string;
  search: string;
  empty: string;
  archived: string;
  move: string;
  toggle: string;
  all: string;
  matches: string;
  review: string;
  apply: string;
  reset: string;
  clear: string;
  cancel: string;
  tty: string;
}

const labels: Record<Language, PickerText> = {
  ko: {
    selected: n => `선택 ${n}개`, total: n => `전체 ${n}개`, hidden: n => `선택 중 ${n}개 숨김`,
    search: '검색', empty: '일치하는 세션이 없습니다.', archived: '보관',
    move: '이동', toggle: '선택', all: '전체 선택/해제', matches: '검색 결과 선택/해제',
    review: '선택 검토', apply: '검색 적용', reset: '초기화', clear: '입력 지우기', cancel: '취소',
    tty: '세션 선택은 터미널에서 실행하세요. 목록만 보려면 --list를 사용하세요.',
  },
  en: {
    selected: n => `${n} selected`, total: n => `${n} total`, hidden: n => `${n} selected but hidden`,
    search: 'Search', empty: 'No matching sessions.', archived: 'Archived',
    move: 'Move', toggle: 'Toggle', all: 'Toggle all', matches: 'Toggle matches',
    review: 'Review', apply: 'Apply search', reset: 'Reset', clear: 'Clear input', cancel: 'Cancel',
    tty: 'Run in a terminal to select sessions. Use --list to view them without selecting.',
  },
  ja: {
    selected: n => `${n}件選択中`, total: n => `全${n}件`, hidden: n => `選択中の${n}件は非表示`,
    search: '検索', empty: '一致するセッションはありません。', archived: 'アーカイブ',
    move: '移動', toggle: '選択', all: '全選択/解除', matches: '検索結果を選択/解除',
    review: '選択を確認', apply: '検索を適用', reset: 'リセット', clear: '入力を消去', cancel: '中止',
    tty: 'セッションを選択するにはターミナルで実行してください。一覧を見るには --list を使います。',
  },
  zh: {
    selected: n => `已选 ${n} 个`, total: n => `共 ${n} 个`, hidden: n => `已隐藏 ${n} 个选中的会话`,
    search: '搜索', empty: '没有匹配的会话。', archived: '已归档',
    move: '移动', toggle: '选择', all: '全选/取消全选', matches: '全选/取消全选搜索结果',
    review: '查看所选项', apply: '应用搜索', reset: '重置', clear: '清空输入', cancel: '取消',
    tty: '请在终端中运行以选择会话。如需仅查看列表，请使用 --list。',
  },
  'zh-Hant': {
    selected: n => `已選 ${n} 個`, total: n => `共 ${n} 個`, hidden: n => `已隱藏 ${n} 個選取的對話`,
    search: '搜尋', empty: '沒有符合條件的對話。', archived: '已封存',
    move: '移動', toggle: '選取', all: '全選/取消全選', matches: '全選/取消全選搜尋結果',
    review: '檢視所選項目', apply: '套用搜尋', reset: '重設', clear: '清除輸入', cancel: '取消',
    tty: '請在終端機中執行以選取對話。如只需檢視清單，請使用 --list。',
  },
};

// 선택 화면의 언어별 문구 조회
export function pickerText(): PickerText {
  return labels[language()];
}
