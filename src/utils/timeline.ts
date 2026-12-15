// Timeline data configuration file
// Used to manage data for the timeline page
const timelineModules = import.meta.glob('../content/timeline/*.json', { eager: true });

export interface TimelineItem {
    id: string;
    title: string;
    description: string;
    type: "education" | "work" | "project" | "achievement";
    startDate: string;
    endDate?: string; // If empty, it means current
    location?: string;
    organization?: string;
    position?: string;
    skills?: string[];
    achievements?: string[];
    links?: {
        name: string;
        url: string;
        type: "certificate" | "project" | "other";
    }[];
    icon?: string; // Iconify icon name
    color?: string;
    featured?: boolean;
    order?: number;
    basePath?: string;
}

const compareTimeline = (a: TimelineItem, b: TimelineItem) => {
    const orderA = typeof a.order === "number" ? a.order : Number.POSITIVE_INFINITY;
    const orderB = typeof b.order === "number" ? b.order : Number.POSITIVE_INFINITY;
    if (orderA !== orderB) return orderA - orderB;
    return new Date(b.startDate).getTime() - new Date(a.startDate).getTime();
};

export const timelineData: TimelineItem[] = Object.entries(timelineModules).map(([path, mod]: [string, any]) => {
    const id = path.split('/').pop()?.replace('.json', '') || '';
    const data = mod.default;
    const basePath = path.replace('../', '').replace(/\/[^/]+$/, '');
    return { id, ...data, basePath } as TimelineItem;
}).sort(compareTimeline);

// Get timeline statistics
export const getTimelineStats = () => {
    const total = timelineData.length;
    const byType = {
        education: timelineData.filter((item) => item.type === "education").length,
        work: timelineData.filter((item) => item.type === "work").length,
        project: timelineData.filter((item) => item.type === "project").length,
        achievement: timelineData.filter((item) => item.type === "achievement")
            .length,
    };
    return { total, byType };
};


// Get timeline items by type
export const getTimelineByType = (type?: string) => {
    if (!type || type === "all") {
        return [...timelineData].sort(compareTimeline);
    }
    return timelineData
        .filter((item) => item.type === type)
        .sort(compareTimeline);
};


// Get featured timeline items
export const getFeaturedTimeline = () => {
    return timelineData
        .filter((item) => item.featured)
        .sort(compareTimeline);
};


// Get current ongoing items
export const getCurrentItems = () => {
    return timelineData.filter((item) => !item.endDate);
};


// Calculate total work experience
export const getTotalWorkExperience = () => {
    const workItems = timelineData.filter((item) => item.type === "work");
    let totalMonths = 0;
    workItems.forEach((item) => {
        const startDate = new Date(item.startDate);
        const endDate = item.endDate ? new Date(item.endDate) : new Date();
        const diffTime = Math.abs(endDate.getTime() - startDate.getTime());
        const diffMonths = Math.ceil(diffTime / (1000 * 60 * 60 * 24 * 30));
        totalMonths += diffMonths;
    });
    return {
        years: Math.floor(totalMonths / 12),
        months: totalMonths % 12,
    };
};