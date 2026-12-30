import axios from 'axios';
const backendPort = import.meta.env.VITE_API_PORT || '5000';
export const API_ORIGIN =
  import.meta.env.VITE_API_ORIGIN ||
  `${window.location.protocol}//${window.location.hostname}:${backendPort}`;
const api=axios.create({baseURL:`${API_ORIGIN}/api`});
api.interceptors.request.use(c=>{const t=localStorage.getItem('qm_token');if(t)c.headers.Authorization=`Bearer ${t}`;const attemptId=String(c.url||'').match(/\/attempts\/(\d+)(?:\/|$)/)?.[1];if(attemptId){const guestToken=localStorage.getItem(`qm_guest_attempt_${attemptId}`);if(guestToken)c.headers['X-Guest-Attempt-Token']=guestToken;}return c;});
export default api;
