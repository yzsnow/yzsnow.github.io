// Diary data configuration file
// Used to manage data for the diary display page
const diaryModules = import.meta.glob('../content/diary/**/*.json', { eager: true });

export interface Moment {
    id: string;
    title?: string;
    content: string;
    date: string;
    images?: string[];
    order?: number;
    basePath?: string;
}

export const moments: Moment[] = Object.entries(diaryModules).map(([path, mod]: [string, any]) => {
    const id = path.split('/').pop()?.replace('.json', '') || '';
    const data = mod.default as any;
    const basePath = path.replace('../', '').replace(/\/[^/]+$/, '');
    const moment: Moment = {
        id,
        ...data,
        basePath,
    };
    return moment;
});

// Sort moments by custom order (if set), then date descending
export const sortedMoments = [...moments].sort((a, b) => {
    const orderA = typeof a.order === "number" ? a.order : Number.POSITIVE_INFINITY;
    const orderB = typeof b.order === "number" ? b.order : Number.POSITIVE_INFINITY;
    if (orderA !== orderB) return orderA - orderB;
    return new Date(b.date).getTime() - new Date(a.date).getTime();
});