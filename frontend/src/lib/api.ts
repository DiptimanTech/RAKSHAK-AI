import axios, { type InternalAxiosRequestConfig } from "axios";
import { auth } from "./firebase";

export const api = axios.create({
  baseURL: process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000/api/v1",
});

type SessionRequest = InternalAxiosRequestConfig & { sessionUid?: string; refreshed?: boolean };

api.interceptors.request.use(async (config: SessionRequest) => {
  // Page effects can run before Firebase restores a persistent sign-in.
  await auth.authStateReady();
  const user = auth.currentUser;
  if (config.sessionUid && config.sessionUid !== user?.uid) {
    throw new axios.CanceledError("Account changed");
  }
  if (user) {
    config.sessionUid = user.uid;
    const token = await user.getIdToken();
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

// Only retry reads, once, and only for the account that started the request.
api.interceptors.response.use(undefined, async (error) => {
  if (!axios.isAxiosError(error) || error.response?.status !== 401) throw error;
  const config: SessionRequest | undefined = error.config;
  const user = auth.currentUser;
  if (!config || config.method !== "get" || config.refreshed || !config.sessionUid || config.signal?.aborted) throw error;
  if (!user || config.sessionUid !== user.uid) throw new axios.CanceledError("Account changed");
  config.refreshed = true;
  await user.getIdToken(true);
  return api.request(config);
});
