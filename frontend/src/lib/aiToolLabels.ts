const LABELS: Record<string, string> = {
  search_leads: 'Searched leads',
  get_lead_details: 'Read a lead',
  get_lead_activity: 'Read lead activity',
  get_pipeline_metrics: 'Checked pipeline metrics',
  get_overdue_followups: 'Checked overdue follow-ups',
  draft_followup_email: 'Drafted an email',
  create_followup_task: 'Proposed a follow-up',
};
export const toolLabel = (tool: string): string => LABELS[tool] ?? tool;
