import axios from "axios";

axios.interceptors.request.use((config) => {
  const token = localStorage.getItem("admin_token");
  const needsAuth =
    config.url?.startsWith("/api/admin") ||
    config.url === "/api/chat" ||
    config.url?.startsWith("/api/chats");
  if (token && needsAuth) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

axios.interceptors.response.use(
  (res) => res,
  (err) => {
    if (err.response?.status === 401) {
      localStorage.removeItem("admin_token");
      if (window.location.pathname.startsWith("/admin")) {
        window.location.href = "/login";
      }
    }
    return Promise.reject(err);
  }
);

export default axios;