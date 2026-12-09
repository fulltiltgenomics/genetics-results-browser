import axios from "axios";
import { reloadOnLoginRequired } from "../features/auth/loginRequired";
const apiUrl = import.meta.env.VITE_API_URL;

console.log("apiUrl", apiUrl);

const api = axios.create({
  baseURL: apiUrl,
  headers: {
    "Content-Type": "application/json",
  },
  withCredentials: true, // important for cookies
});
reloadOnLoginRequired(api);

export default api;
