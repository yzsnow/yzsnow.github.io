// Project data configuration file
// Used to manage data for the project display page
const projectModules = import.meta.glob('../content/projects/**/*.json', { eager: true });

export interface Project {
    id: string;
    title: string;
    description: string;
    image: string;
    category: "library" | "ai" | "software" | "website" | "game";
    techStack: string[];
    status: "completed" | "in-progress" | "planned";
    demoUrl?: string;
    sourceUrl?: string;
    startDate: string;
    endDate?: string;
    featured?: boolean;
    tags?: string[];
    order?: number;
    basePath?: string;
}

export const projectsData: Project[] = Object.entries(projectModules).map(([path, mod]: [string, any]) => {
    const id = path.split('/').pop()?.replace('.json', '') || '';
    const data = mod.default as any;
    const basePath = path.replace('../', '').replace(/\/[^/]+$/, '');
    const project: Project = {
        id,
        ...data,
        demoUrl: data.demoUrl ?? data.liveDemo,
        sourceUrl: data.sourceUrl ?? data.sourceCode,
        basePath,
    };
    return project;
}).sort((a, b) => {
    const orderA = typeof a.order === "number" ? a.order : Number.POSITIVE_INFINITY;
    const orderB = typeof b.order === "number" ? b.order : Number.POSITIVE_INFINITY;
    if (orderA !== orderB) return orderA - orderB;
    return String(b.startDate || "").localeCompare(String(a.startDate || ""));
});

// Get project statistics
export const getProjectStats = () => {
    const total = projectsData.length;
    const completed = projectsData.filter((p) => p.status === "completed").length;
    const inProgress = projectsData.filter(
        (p) => p.status === "in-progress",
    ).length;
    const planned = projectsData.filter((p) => p.status === "planned").length;
    return {
        total,
        byStatus: {
            completed,
            inProgress,
            planned,
        },
    };
};

// Get projects by category
export const getProjectsByCategory = (category?: string) => {
    if (!category || category === "all") {
        return projectsData;
    }
    return projectsData.filter((p) => p.category === category);
};

// Get featured projects
export const getFeaturedProjects = () => {
    return projectsData.filter((p) => p.featured);
};

// Get all tech stacks
export const getAllTechStack = () => {
    const techSet = new Set<string>();
    projectsData.forEach((project) => {
        project.techStack.forEach((tech) => techSet.add(tech));
    });
    return Array.from(techSet).sort();
};