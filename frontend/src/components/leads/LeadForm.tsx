import { useState } from 'react';
import type { FormEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { leadsApi } from '../../api/leads';
import type { Lead, CreateLeadData, LeadStatus, LeadSource } from '../../types';
import { Button } from '../ui/Button';
import { Input } from '../ui/Input';
import { Select } from '../ui/Select';
import { useStages } from '../../hooks/useStages';
import { useAssignees } from '../../hooks/useAssignees';
import { useAuthStore } from '../../store/authStore';

interface LeadFormProps {
  lead?: Lead;
  onSuccess: () => void;
}

const SOURCE_OPTIONS = [
  { value: 'Website', label: 'Website' },
  { value: 'Instagram', label: 'Instagram' },
  { value: 'Referral', label: 'Referral' },
];

interface FormErrors {
  name?: string;
  email?: string;
  source?: string;
}

export const LeadForm = ({ lead, onSuccess }: LeadFormProps) => {
  const queryClient = useQueryClient();
  const isEditing = !!lead;
  const { stages } = useStages();
  const statusOptions = stages.map((s) => ({ value: s.key, label: s.label }));
  // A lead can sit in a stage that was configured away; keep it selectable so editing other fields never changes the stage by accident.
  if (lead && !statusOptions.some((o) => o.value === lead.status)) statusOptions.push({ value: lead.status, label: lead.status });

  const [form, setForm] = useState<CreateLeadData>({
    name: lead?.name ?? '',
    email: lead?.email ?? '',
    status: lead?.status ?? '',
    source: lead?.source ?? '' as LeadSource,
    notes: lead?.notes ?? '',
  });

  const [errors, setErrors] = useState<FormErrors>({});

  // Assignee picker. The server decides who is eligible (GET /users); it is the authority, this only shows the choice.
  const { assignees, isLoading: assigneesLoading, isError: assigneesError } = useAssignees();
  const me = useAuthStore((s) => s.user);
  const currentAssignee = lead?.assignedTo && typeof lead.assignedTo === 'object' ? lead.assignedTo : null;
  const originalAssigneeId = currentAssignee?._id ?? (typeof lead?.assignedTo === 'string' ? lead.assignedTo : '');
  const [assigneeId, setAssigneeId] = useState<string>(originalAssigneeId);
  const assigneeOptions = assignees.map((a) => ({ value: a._id, label: a._id === me?.id ? `${a.name} (you)` : a.name }));
  // Keep the current assignee visible even when they are not in the eligible list (e.g. a rep editing a lead an admin assigned to a colleague).
  if (originalAssigneeId && !assigneeOptions.some((o) => o.value === originalAssigneeId)) {
    assigneeOptions.push({ value: originalAssigneeId, label: currentAssignee?.name ?? 'Current assignee' });
  }
  // A sales user cannot hand a colleague's lead back, so don't offer a change the server would refuse.
  const assigneeLocked = !!originalAssigneeId && me?.role !== 'admin' && originalAssigneeId !== me?.id;

  const validate = (): boolean => {
    const newErrors: FormErrors = {};
    if (!form.name.trim() || form.name.length < 2) {
      newErrors.name = 'Name must be at least 2 characters';
    }
    if (!form.email.trim() || !/^\S+@\S+\.\S+$/.test(form.email)) {
      newErrors.email = 'Please enter a valid email';
    }
    if (!form.source) {
      newErrors.source = 'Please select a source';
    }
    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const createMutation = useMutation({
    mutationFn: leadsApi.createLead,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['leads'] });
      queryClient.invalidateQueries({ queryKey: ['lead-score'] });
      queryClient.invalidateQueries({ queryKey: ['analytics'] });
      queryClient.invalidateQueries({ queryKey: ['lead-stats'] });
      toast.success('Lead created successfully!');
      onSuccess();
    },
    onError: (error: { response?: { data?: { message?: string } } }) => {
      toast.error(error.response?.data?.message ?? 'Failed to create lead');
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: Partial<CreateLeadData> }) =>
      leadsApi.updateLead(id, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['leads'] });
      queryClient.invalidateQueries({ queryKey: ['lead-score'] });
      queryClient.invalidateQueries({ queryKey: ['analytics'] });
      queryClient.invalidateQueries({ queryKey: ['lead-stats'] });
      toast.success('Lead updated successfully!');
      onSuccess();
    },
    onError: (error: { response?: { data?: { message?: string } } }) => {
      toast.error(error.response?.data?.message ?? 'Failed to update lead');
    },
  });

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!validate()) return;

    // An untouched status on a new lead is omitted so the server applies the first open stage.
    const { status, ...rest } = form;
    const base = status ? form : rest;
    // assignedTo is only sent when it changed (or is set on a new lead), so saving other fields never re-triggers an assignment.
    const payload: Partial<CreateLeadData> = { ...base };
    if (assigneeId !== originalAssigneeId) payload.assignedTo = assigneeId || null;
    if (isEditing && lead) {
      updateMutation.mutate({ id: lead._id, data: payload });
    } else {
      createMutation.mutate(payload as CreateLeadData);
    }
  };

  const isLoading = createMutation.isPending || updateMutation.isPending;

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <Input
        label="Full Name"
        placeholder="e.g. Rahul Sharma"
        value={form.name}
        onChange={(e) => setForm({ ...form, name: e.target.value })}
        error={errors.name}
      />

      <Input
        label="Email Address"
        type="email"
        placeholder="e.g. rahul@example.com"
        value={form.email}
        onChange={(e) => setForm({ ...form, email: e.target.value })}
        error={errors.email}
      />

      <div className="grid grid-cols-2 gap-3">
        <Select
          label="Status"
          value={form.status}
          onChange={(e) => setForm({ ...form, status: e.target.value as LeadStatus })}
          options={statusOptions}
          placeholder={isEditing ? undefined : 'Default stage'}
        />
        <Select
          label="Source"
          value={form.source}
          onChange={(e) => setForm({ ...form, source: e.target.value as LeadSource })}
          options={SOURCE_OPTIONS}
          placeholder="Select source"
          error={errors.source}
        />
      </div>

      <div>
        <Select
          label="Assigned to"
          value={assigneeId}
          onChange={(e) => setAssigneeId(e.target.value)}
          options={assigneeOptions}
          placeholder={assigneesLoading ? 'Loading people…' : 'Unassigned'}
          disabled={assigneeLocked}
          data-testid="assignee-select"
        />
        {assigneeLocked && (
          <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>Only an admin can change who this lead is assigned to.</p>
        )}
        {assigneesError && (
          <p className="text-xs mt-1 text-red-600 dark:text-red-400" role="alert">Couldn't load the list of people. You can still save; the assignee won't change.</p>
        )}
      </div>

      <div>
        <label className="label" htmlFor="lead-notes">Notes (optional)</label>
        <textarea
          id="lead-notes"
          className="input resize-none"
          rows={3}
          placeholder="Any additional notes..."
          value={form.notes}
          onChange={(e) => setForm({ ...form, notes: e.target.value })}
          maxLength={500}
        />
        <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>
          {form.notes?.length ?? 0}/500
        </p>
      </div>

      <div className="flex gap-3 pt-2">
        <Button type="button" variant="secondary" onClick={onSuccess} className="flex-1">
          Cancel
        </Button>
        <Button type="submit" isLoading={isLoading} className="flex-1">
          {isEditing ? 'Update Lead' : 'Create Lead'}
        </Button>
      </div>
    </form>
  );
};
