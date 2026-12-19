import { language } from './locale.ts';

import type { Language } from './locale.ts';

interface PickerText {
  selected: (count: number) => string;
  total: (count: number) => string;
  archived: string;
  move: string;
  toggle: string;
  all: string;
  review: string;
  cancel: string;
  tty: string;
}

const labels: Record<Language, PickerText> = {
  ko: {
    selected: n => `선택 ${n}개`, total: n => `전체 ${n}개`, archived: '보관',
    move: '이동', toggle: '선택', all: '전체 선택', review: '삭제 확인', cancel: '취소',
    tty: '세션을 선택하려면 터미널에서 실행하세요.',
  },
  en: {
    selected: n => `${n} selected`, total: n => `${n} total`, archived: 'Archived',
    move: 'Move', toggle: 'Select', all: 'Select all', review: 'Review deletion', cancel: 'Cancel',
    tty: 'Run in a terminal to select sessions.',
  },
  ja: {
    selected: n => `${n}件選択中`, total: n => `全${n}件`, archived: 'アーカイブ',
    move: '移動', toggle: '選択', all: '全選択', review: '削除の確認', cancel: '中止',
    tty: 'セッションを選択するにはターミナルで実行してください。',
  },
  zh: {
    selected: n => `已选 ${n} 个`, total: n => `共 ${n} 个`, archived: '已归档',
    move: '移动', toggle: '选择', all: '全选', review: '确认删除', cancel: '取消',
    tty: '请在终端中运行以选择会话。',
  },
  'zh-Hant': {
    selected: n => `已選 ${n} 個`, total: n => `共 ${n} 個`, archived: '已封存',
    move: '移動', toggle: '選取', all: '全選', review: '確認刪除', cancel: '取消',
    tty: '請在終端機中執行以選取對話。',
  },
};

// 선택 화면의 언어별 문구 조회
export function pickerText(): PickerText {
  return labels[language()];
}
