// Album data configuration file
// Used to manage data for the album display page
const albumModules = import.meta.glob('../content/albums/**/*.json', { eager: true });

export interface Photo {
    src: string;
    alt?: string;
    title?: string;
    description?: string;
    tags?: string[];
    date?: string;
    width?: number;
    height?: number;
}

export interface AlbumGroup {
    id: string;
    title: string;
    description?: string;
    cover: string;
    date: string;
    location?: string;
    tags?: string[];
    layout?: "grid" | "masonry" | "list";
    columns?: number;
    photos: Photo[];
    visible?: boolean;
    order?: number;
    basePath?: string;
}

export const albums: AlbumGroup[] = Object.entries(albumModules).map(([path, mod]: [string, any]) => {
    const id = path.split('/').pop()?.replace('.json', '') || '';
    const data = mod.default as any;
    // Get directory path relative to src/
    const basePath = path.replace('../', '').replace(/\/[^/]+$/, '');

    const album: AlbumGroup = {
        id,
        ...data,
        photos: data.photos || [],
        visible: data.visible !== false, // 默认为 true
        basePath,
    };
    return album;
});

// Sort albums by custom order (if set), then date descending
export const sortedAlbums = [...albums].sort((a, b) => {
    const orderA = typeof a.order === "number" ? a.order : Number.POSITIVE_INFINITY;
    const orderB = typeof b.order === "number" ? b.order : Number.POSITIVE_INFINITY;
    if (orderA !== orderB) return orderA - orderB;
    return new Date(b.date).getTime() - new Date(a.date).getTime();
});