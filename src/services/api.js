import axios from 'axios';
import { supabase } from '../lib/supabase';
import { getCurrentOffre } from '../lib/workspace';

const api = axios.create({
  baseURL: '/api',
  timeout: 30000
});

// Middleware Axios: Injecter le Token Supabase dans chaque requête
api.interceptors.request.use(async (config) => {
  const { data: { session } } = await supabase.auth.getSession();
  if (session?.access_token) {
    config.headers.Authorization = `Bearer ${session.access_token}`;
  }
  // Espace de travail actif : le serveur filtre toutes les données dessus
  config.headers['X-Offre'] = getCurrentOffre();
  return config;
}, (error) => {
  return Promise.reject(error);
});

// Prospects
export const getProspectDetail = (id) => api.get(`/prospects/${id}`);
export const getProspectLogs = (id) => api.get(`/prospects/${id}/logs`);
export const getProspects = (params) => api.get('/prospects', { params });
export const getProspectStats = () => api.get('/prospects/stats');
export const getKanbanData = () => api.get('/prospects/kanban');
export const createProspect = (data) => api.post('/prospects', data);
export const updateProspect = (id, data) => api.patch(`/prospects/${id}`, data);
export const deleteProspect = (id) => api.delete(`/prospects/${id}`);
export const bulkDeleteProspects = (ids) => api.delete('/prospects', { data: { ids } });
export const bulkUpdateProspects = (ids, updates) => api.post('/prospects/bulk-update', { ids, updates });

// Analytics
export const getDailyReport = (days = 30) => api.get(`/analytics/daily-report?days=${days}`);
export const getAnalyticsSummary = () => api.get('/analytics/summary');
export const getCallSession = (from, to) => api.get('/analytics/call-session', { params: { from, to } });
export const getCallsReport =(days = 30) => api.get(`/analytics/calls-report?days=${days}`);

// Import
export const uploadFile = (files, useFilter = true, reqData = {}) => {
  const formData = new FormData();
  if (Array.isArray(files)) {
    files.forEach(f => formData.append('files', f));
  } else {
    formData.append('files', files);
  }
  formData.append('useFilter', useFilter);
  if (reqData && reqData.category) {
    formData.append('category', reqData.category);
  }
  if (reqData && reqData.enrichPhones) {
    formData.append('enrichPhones', 'true');
  }
  return api.post('/imports/upload', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
    timeout: 120000
  });
};

// Enrichissement des téléphones (TomTom ou Google Places)
export const getEnrichmentStatus = () => api.get('/enrichment/status');
export const getPendingEnrichmentCount = (params) => api.get('/enrichment/phones/pending', { params });
export const startPhoneEnrichment = (filter) => api.post('/enrichment/phones/bulk', filter);
export const getEnrichmentJob = (id) => api.get(`/enrichment/jobs/${id}`);
export const cancelEnrichmentJob = (id) => api.post(`/enrichment/jobs/${id}/cancel`);
// Contacts LinkedIn (recherche X-ray via Serper.dev)
export const getLinkedinStatus = () => api.get('/linkedin/status');
export const getLinkedinPending = (params) => api.get('/linkedin/pending', { params });
export const runLinkedinBatch = (body) => api.post('/linkedin/batch', body, { timeout: 60000 });
export const getLinkedinContacts = (params) => api.get('/linkedin/contacts', { params });
export const getLinkedinContactsByProspects = (ids) => api.get('/linkedin/by-prospects', { params: { ids: ids.join(',') } });
export const searchProspectLinkedin = (id) => api.post(`/linkedin/prospects/${id}/search`, {}, { timeout: 60000 });
export const deleteLinkedinContact = (id) => api.delete(`/linkedin/contacts/${id}`);
// Assistant IA (questions sur les prospects, lecture seule)
export const getAssistantStatus = () => api.get('/assistant/status');
export const askAssistant = (messages) => api.post('/assistant/chat', { messages }, { timeout: 60000 });
export const enrichProspectPhone = (id) => api.post(`/enrichment/prospects/${id}/phone`, {}, { timeout: 60000 });

export const previewFile = (files, useFilter = true) => {
  const formData = new FormData();
  if (Array.isArray(files)) {
    files.forEach(f => formData.append('files', f));
  } else {
    formData.append('files', files);
  }
  formData.append('useFilter', useFilter);
  return api.post('/imports/preview', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
    timeout: 120000
  });
};

export const getImportHistory = () => api.get('/imports');
export const getImportCounts = () => api.get('/imports/counts');
export const deleteImport = (id) => api.delete(`/imports/${id}`);
export const bulkDeleteImports = (ids) => api.post('/imports/bulk-delete', { ids });
export const updateImportOrder = (ids) => api.patch('/imports/reorder', { ids });
export const updateImportStatus = (id, is_completed) => api.patch(`/imports/${id}`, { is_completed });
export const updateImport = (id, data) => api.patch(`/imports/${id}`, data);

// SMS
export const getSmsTemplates = () => api.get('/sms/templates');
export const generateSmsLink = (prospectId) => api.get(`/sms/generate/${prospectId}`);

// Planning
export const getPlanningTasks = (params) => api.get('/planning', { params });
export const createPlanningTask = (data) => api.post('/planning', data);
export const updatePlanningTask = (id, data) => api.patch(`/planning/${id}`, data);
export const deletePlanningTask = (id) => api.delete(`/planning/${id}`);
// Billing
export const getInvoices = (params) => api.get('/billing', { params });
export const getInvoiceDetail = (id) => api.get(`/billing/${id}`);
export const createInvoice = (data) => api.post('/billing', data);
export const updateInvoiceStatus = (id, status) => api.patch(`/billing/${id}/status`, { status });
export const deleteInvoice = (id) => api.delete(`/billing/${id}`);
export const processRecurringBilling = () => api.post('/billing/process-recurring');

// Products
export const getProducts = () => api.get('/products');
export const createProduct = (data) => api.post('/products', data);
export const updateProduct = (id, data) => api.patch(`/products/${id}`, data);
export const deleteProduct = (id) => api.delete(`/products/${id}`);

// Folders
export const getFolders = () => api.get('/folders');
export const createFolder = (data) => api.post('/folders', data);
export const deleteFolder = (id) => api.delete(`/folders/${id}`);

export default api;
