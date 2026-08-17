const API_BASE_URL = 'http://127.0.0.1:8000';

export interface ProjectCreateReq {
  title: string;
  genre: string;
  sub_genres: string[];
  character_setting?: string;
  world_setting?: string;
  plot_idea?: string;
}

export interface OutlineReq {
  title: string;
  genre: string;
  sub_genres: string[];
  total_chapters: number;
  character_setting: string;
  world_setting: string;
  plot_idea: string;
  custom_outline_prompt?: string;
}

/**
 * API token.
 *
 * Lấy qua lệnh Tauri `get_api_token`, tức là token đi thẳng từ tiến trình Tauri
 * sang webview và không bao giờ nằm trong bundle tĩnh.
 *
 * Việc lấy token luôn là lazy: `output: 'export'` prerender toàn bộ trang lúc
 * build, khi đó chưa có window lẫn Tauri, nên không được chạm vào ở top level.
 */
let tokenPromise: Promise<string> | null = null;

async function getApiToken(): Promise<string> {
  if (typeof window === 'undefined') return '';

  if (!tokenPromise) {
    tokenPromise = (async () => {
      try {
        const { invoke } = await import('@tauri-apps/api/core');
        return await invoke<string>('get_api_token');
      } catch (e) {
        // Chạy trong trình duyệt thường (next dev) chứ không phải Tauri.
        // Cho phép đặt token thủ công để dev, nếu không thì trả rỗng và
        // request sẽ nhận 401 kèm thông báo rõ ràng từ backend.
        const manual =
          typeof localStorage !== 'undefined'
            ? localStorage.getItem('TINIX_API_TOKEN')
            : null;
        if (manual) return manual;
        console.warn('Không lấy được API token:', e);
        return '';
      }
    })();
  }
  return tokenPromise;
}

/** Xoá token đã cache — gọi khi backend khởi động lại và sinh token mới. */
export function resetApiToken() {
  tokenPromise = null;
}

async function apiFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const token = await getApiToken();
  const headers = new Headers(init.headers);
  if (token) headers.set('Authorization', `Bearer ${token}`);
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  return fetch(`${API_BASE_URL}${path}`, { ...init, headers });
}

async function getJson(path: string, errorMessage: string) {
  const res = await apiFetch(path);
  if (!res.ok) throw new Error(errorMessage);
  return res.json();
}

async function postJson(path: string, data: unknown, errorMessage: string) {
  const res = await apiFetch(path, { method: 'POST', body: JSON.stringify(data) });
  if (!res.ok) throw new Error(errorMessage);
  return res.json();
}

export const api = {
  // Check health — endpoint công khai, không cần token.
  // Dùng fetch trần để vẫn kiểm tra được backend ngay cả khi chưa có token.
  async checkHealth() {
    const res = await fetch(`${API_BASE_URL}/health`);
    if (!res.ok) throw new Error('Network error');
    return res.json();
  },

  // Projects
  async listProjects() {
    return getJson('/projects', 'Failed to fetch projects');
  },

  async getProject(id: string) {
    return getJson(`/projects/${id}`, 'Failed to fetch project');
  },

  // Get genres
  async getGenres() {
    return getJson('/genres', 'Failed to fetch genres');
  },

  // Generate outline
  async generateOutline(data: OutlineReq) {
    return postJson('/generate-outline', data, 'Outline generation failed');
  },

  // Create project
  async createProject(data: ProjectCreateReq) {
    return postJson('/projects', data, 'Create project failed');
  },

  // Get generic config
  async getGenerationConfig() {
    return getJson('/config/generation', 'Failed to fetch config');
  },

  // Get backends
  async getBackends() {
    return getJson('/config/backends', 'Failed to fetch backends');
  },

  // Task Management
  async listTasks() {
    return getJson('/tasks', 'Failed to fetch tasks');
  },

  async startBulkGen(data: { project_id: string, chapter_nums: number[], use_reflection?: boolean }) {
    return postJson('/tasks/generate-bulk', data, 'Failed to start bulk generation');
  },

  async cancelTask(taskId: string) {
    const res = await apiFetch(`/tasks/${taskId}`, { method: 'DELETE' });
    return res.json();
  }
};
