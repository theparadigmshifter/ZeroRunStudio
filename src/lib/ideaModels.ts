export type IdeaModelOptionId =
  | 'flash-lite'
  | 'hydrogen-fast'
  | 'hydrogen-creative'
  | 'hydrogen-deep'
  | 'hydrogen-max';

export interface IdeaModelOption {
  id: IdeaModelOptionId;
  label: string;
  shortLabel: string;
  model: 'gemini-3.1-flash-lite' | 'gemini-4-hydrogen';
  thinkingLevel: 'MINIMAL' | 'LOW' | 'MEDIUM' | 'HIGH' | 'XHIGH';
  speedNote: string;
  qualityNote: string;
  costLabel: string;
}

export const IDEA_MODEL_OPTIONS: IdeaModelOption[] = [
  {
    id: 'flash-lite',
    label: 'Gemini 3.1 Flash Lite · Instant',
    shortLabel: 'Flash Lite (Fast)',
    model: 'gemini-3.1-flash-lite',
    thinkingLevel: 'MINIMAL',
    speedNote: '~1s',
    qualityNote: 'Rapid brainstorm sparks',
    costLabel: '$0.00 Free',
  },
  {
    id: 'hydrogen-fast',
    label: 'Gemini 4 Hydrogen · Punchy',
    shortLabel: 'Hydrogen Low',
    model: 'gemini-4-hydrogen',
    thinkingLevel: 'LOW',
    speedNote: '~2–3s',
    qualityNote: 'Crisp hooks & clean rewrites',
    costLabel: '$0.00 Free',
  },
  {
    id: 'hydrogen-creative',
    label: 'Gemini 4 Hydrogen · Creative',
    shortLabel: 'Hydrogen Medium',
    model: 'gemini-4-hydrogen',
    thinkingLevel: 'MEDIUM',
    speedNote: '~4–6s',
    qualityNote: 'Sharper irony & subtext',
    costLabel: '$0.00 Free',
  },
  {
    id: 'hydrogen-deep',
    label: 'Gemini 4 Hydrogen · Deep Director',
    shortLabel: 'Hydrogen High',
    model: 'gemini-4-hydrogen',
    thinkingLevel: 'HIGH',
    speedNote: '~7–10s',
    qualityNote: 'Layered narrative craft',
    costLabel: '$0.00 Free',
  },
  {
    id: 'hydrogen-max',
    label: 'Gemini 4 Hydrogen · Max Reasoning',
    shortLabel: 'Hydrogen XHigh',
    model: 'gemini-4-hydrogen',
    thinkingLevel: 'XHIGH',
    speedNote: '~12–16s',
    qualityNote: 'Flagship campaign synthesis',
    costLabel: '$0.00 Free',
  },
];

export const DEFAULT_IDEA_MODEL_ID: IdeaModelOptionId = 'hydrogen-creative';

export function getIdeaModelOption(id?: string): IdeaModelOption {
  return (
    IDEA_MODEL_OPTIONS.find((opt) => opt.id === id) ??
    IDEA_MODEL_OPTIONS.find((opt) => opt.id === DEFAULT_IDEA_MODEL_ID) ??
    IDEA_MODEL_OPTIONS[0]
  );
}
