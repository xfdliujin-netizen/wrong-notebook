import type { GradeAnswerResult } from './types';

function extract(text: string, tag: string): string {
    const start = `<${tag}>`;
    const end = `</${tag}>`;
    const s = text.indexOf(start);
    if (s === -1) return '';
    const e = text.indexOf(end, s + start.length);
    const raw = e === -1 ? text.substring(s + start.length) : text.substring(s + start.length, e);
    return raw.trim();
}

/** 解析 AI 批改输出（XML 标签格式），对缺失/非法字段做安全兜底 */
export function parseGradeAnswerResponse(text: string): GradeAnswerResult {
    const isCorrectRaw = extract(text, 'is_correct').toLowerCase();
    const scoreRaw = extract(text, 'score');
    const feedback = extract(text, 'feedback');
    const errorStep = extract(text, 'error_step');
    const suggestion = extract(text, 'suggestion');

    const parsedScore = parseInt(scoreRaw.replace(/[^\d.-]/g, ''), 10);
    const hasScore = Number.isFinite(parsedScore);
    const score = hasScore ? Math.max(0, Math.min(100, parsedScore)) : -1;

    let isCorrect: boolean;
    if (isCorrectRaw.startsWith('true') || isCorrectRaw === '是' || isCorrectRaw === 'yes') isCorrect = true;
    else if (isCorrectRaw.startsWith('false') || isCorrectRaw === '否' || isCorrectRaw === 'no') isCorrect = false;
    else isCorrect = hasScore ? score >= 80 : false;

    return {
        isCorrect,
        score: hasScore ? score : isCorrect ? 100 : 0,
        feedback,
        errorStep,
        suggestion,
    };
}
