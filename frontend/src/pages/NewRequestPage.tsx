import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { ApiError } from '../api/client.ts';
import { catalogApi, jobsApi, type NewRequest } from '../api/jobs.ts';
import { Alert, Button, Card, Field, Input, Select, Textarea } from '../components/ui.tsx';

/** Mysore city centre. Good enough until the map picker arrives in a later phase. */
const DEFAULT_LOCATION = { latitude: 12.2958, longitude: 76.6394 };

const SAFETY_OPTIONS = [
  { value: 'NONE', label: 'No, nothing dangerous' },
  { value: 'POSSIBLE', label: 'Maybe — something seems wrong' },
  { value: 'IMMEDIATE', label: 'Yes, right now (sparks, smoke, flooding, gas)' },
];

const SEVERITY_OPTIONS = [
  { value: 'MINOR', label: 'Minor — annoying but usable' },
  { value: 'MODERATE', label: 'Moderate — hard to use' },
  { value: 'SEVERE', label: 'Severe — completely unusable' },
];

const IMPACT_OPTIONS = [
  { value: 'SINGLE_ROOM', label: 'One room' },
  { value: 'WHOLE_PROPERTY', label: 'The whole property' },
  { value: 'MULTIPLE_PROPERTIES', label: 'More than one property' },
];

const URGENCY_OPTIONS = [
  { value: 'LOW', label: 'Whenever suits you' },
  { value: 'MEDIUM', label: 'Within a few days' },
  { value: 'HIGH', label: 'As soon as possible' },
  { value: 'EMERGENCY', label: 'This is an emergency' },
];

export function NewRequestPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [categoryCode, setCategoryCode] = useState('');
  const [form, setForm] = useState<NewRequest>({
    serviceCode: '',
    problemSummary: '',
    problemDescription: '',
    addressLine: '',
    ...DEFAULT_LOCATION,
    safetyRisk: 'NONE',
    severity: 'MODERATE',
    impact: 'SINGLE_ROOM',
    statedUrgency: 'MEDIUM',
  });
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  /**
   * Generated once when the page mounts and reused for every retry of this form.
   * That is what makes a double tap or a flaky connection produce one job, not two.
   */
  const idempotencyKey = useMemo(() => crypto.randomUUID(), []);

  const categories = useQuery({ queryKey: ['categories'], queryFn: catalogApi.categories });

  const services = useQuery({
    queryKey: ['services', categoryCode],
    queryFn: () => catalogApi.services(categoryCode),
    enabled: categoryCode !== '',
  });

  const submit = useMutation({
    mutationFn: () => jobsApi.create(form, idempotencyKey),
    onSuccess: async ({ job }) => {
      await queryClient.invalidateQueries({ queryKey: ['jobs'] });
      navigate(`/requests/${job.reference}`);
    },
    onError: (caught) => {
      if (caught instanceof ApiError) {
        setError(caught.message);
        setFieldErrors(
          Object.fromEntries((caught.details ?? []).map((d) => [d.field, d.message])),
        );
      } else {
        setError('Could not reach the server.');
      }
    },
  });

  const update = <K extends keyof NewRequest>(key: K, value: NewRequest[K]) =>
    setForm((current) => ({ ...current, [key]: value }));

  const chosenService = services.data?.services.find((s) => s.code === form.serviceCode);

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setFieldErrors({});
    submit.mutate();
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-display text-3xl tracking-tight text-slate-900">Raise a request</h1>
        <p className="text-sm text-slate-600">
          Tell us what is wrong. Our dispatcher picks the right engineer and confirms the visit.
        </p>
      </div>

      {form.safetyRisk === 'IMMEDIATE' && (
        <Alert tone="warning">
          <strong>If anyone is in danger, leave the area and call emergency services first.</strong>
          <br />
          Turn off the mains supply if you can do so safely. We will treat this as an emergency
          and a dispatcher will look at it straight away.
        </Alert>
      )}

      <form onSubmit={handleSubmit} className="space-y-5">
        <Card className="space-y-4">
          <h2 className="font-medium text-slate-900">What do you need?</h2>

          <Field label="Type of work">
            <Select
              value={categoryCode}
              onChange={(e) => {
                setCategoryCode(e.target.value);
                update('serviceCode', '');
              }}
              required
            >
              <option value="">Choose…</option>
              {categories.data?.categories.map((category) => (
                <option key={category.code} value={category.code}>
                  {category.name}
                </option>
              ))}
            </Select>
          </Field>

          {categoryCode && (
            <Field label="The problem" error={fieldErrors.serviceCode}>
              <Select
                value={form.serviceCode}
                onChange={(e) => update('serviceCode', e.target.value)}
                required
                disabled={services.isPending}
              >
                {/* Says loading rather than showing an empty list, which reads as broken. */}
                <option value="">{services.isPending ? 'Loading…' : 'Choose…'}</option>
                {services.data?.services.map((service) => (
                  <option key={service.code} value={service.code}>
                    {service.name}
                  </option>
                ))}
              </Select>
            </Field>
          )}

          {chosenService && (
            <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">
              {chosenService.description} Usually takes about{' '}
              {chosenService.estimatedDurationMinutes} minutes. We aim to be finished within{' '}
              {chosenService.responseHours} hours of your request.
            </p>
          )}
        </Card>

        <Card className="space-y-4">
          <h2 className="font-medium text-slate-900">A few questions</h2>
          <p className="-mt-2 text-xs text-slate-500">
            These decide how quickly we schedule it, so please answer honestly.
          </p>

          <Field label="Is anything dangerous happening right now?">
            <Select
              value={form.safetyRisk}
              onChange={(e) => update('safetyRisk', e.target.value as NewRequest['safetyRisk'])}
            >
              {SAFETY_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
          </Field>

          <Field label="How bad is it?">
            <Select
              value={form.severity}
              onChange={(e) => update('severity', e.target.value as NewRequest['severity'])}
            >
              {SEVERITY_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
          </Field>

          <Field label="How much is affected?">
            <Select
              value={form.impact}
              onChange={(e) => update('impact', e.target.value as NewRequest['impact'])}
            >
              {IMPACT_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
          </Field>

          <Field
            label="How soon do you need someone?"
            hint="We weigh this alongside your answers above, so a genuine emergency is never missed."
          >
            <Select
              value={form.statedUrgency}
              onChange={(e) =>
                update('statedUrgency', e.target.value as NewRequest['statedUrgency'])
              }
            >
              {URGENCY_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
          </Field>
        </Card>

        <Card className="space-y-4">
          <h2 className="font-medium text-slate-900">Details</h2>

          <Field label="Short summary" error={fieldErrors.problemSummary}>
            <Input
              value={form.problemSummary}
              onChange={(e) => update('problemSummary', e.target.value)}
              placeholder="Kitchen pipe dripping"
              required
            />
          </Field>

          <Field
            label="What is happening?"
            hint="A sentence or two. The more we know, the better we can prepare."
            error={fieldErrors.problemDescription}
          >
            <Textarea
              value={form.problemDescription}
              onChange={(e) => update('problemDescription', e.target.value)}
              placeholder="The pipe under the kitchen sink has dripped steadily since this morning."
              required
            />
          </Field>

          <Field label="Address" error={fieldErrors.addressLine}>
            <Input
              value={form.addressLine}
              onChange={(e) => update('addressLine', e.target.value)}
              placeholder="14 Kalidasa Road, Jayalakshmipuram, Mysore"
              required
            />
          </Field>

          <div className="grid grid-cols-2 gap-3">
            <Field label="Latitude" error={fieldErrors.latitude}>
              <Input
                type="number"
                step="0.0001"
                value={form.latitude}
                onChange={(e) => update('latitude', Number(e.target.value))}
                required
              />
            </Field>
            <Field label="Longitude" error={fieldErrors.longitude}>
              <Input
                type="number"
                step="0.0001"
                value={form.longitude}
                onChange={(e) => update('longitude', Number(e.target.value))}
                required
              />
            </Field>
          </div>

          <Field label="Anything else?" hint="Optional. Gate codes, parking, a dog in the garden.">
            <Textarea
              value={form.additionalNotes ?? ''}
              onChange={(e) => update('additionalNotes', e.target.value)}
            />
          </Field>
        </Card>

        {error && <Alert>{error}</Alert>}

        <div className="flex gap-3">
          <Button type="submit" disabled={submit.isPending}>
            {submit.isPending ? 'Sending…' : 'Send request'}
          </Button>
          <Button type="button" variant="secondary" onClick={() => navigate('/requests')}>
            Cancel
          </Button>
        </div>
      </form>
    </div>
  );
}
