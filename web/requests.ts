const { origin, pathname } = window.location;
const BASE_URL = `${origin}${pathname}`.replace(/\/$/, "");

// The dashboard API needs the tool's ADMIN_TOKEN. It's kept for this browser tab only.
export const getToken = () => sessionStorage.getItem("adminToken") ?? "";
export const setToken = (token: string) => sessionStorage.setItem("adminToken", token);

const authHeaders = () => ({ Authorization: `Bearer ${getToken()}` });

export async function getStatus() {
    const statusResponse = await fetch(`${BASE_URL}/api/status`, { headers: authHeaders() });
    const statusResult = await statusResponse.json();

    return statusResponse.ok ? statusResult : { unauthorised: true, error: statusResult.error };
}

export async function postSync() {
    const syncResponse = await fetch(`${BASE_URL}/api/sync`, { method: "POST", headers: authHeaders() });
    const syncResult = await syncResponse.json();

    return syncResult;
}
