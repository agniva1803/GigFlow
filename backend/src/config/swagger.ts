// Plain OpenAPI 3 object (swagger-jsdoc was removed: it was only used with
// `apis: []`, and pulled in vulnerable transitive dependencies).
const PORT = process.env.PORT ?? 5000;

const definition = {
  openapi: '3.0.0',
  info: {
    title: 'GigFlow API',
    version: '1.0.0',
    description:
      'REST API for GigFlow — a smart leads dashboard with JWT auth, role-based access control, audit trails, and CSV import/export.',
    contact: {
      name: 'Agniva Mukherjee',
      url: 'https://github.com/agniva1803/GigFlow',
    },
    license: { name: 'MIT' },
  },
  servers: [
    { url: `http://localhost:${PORT}/api`, description: 'Local' },
    { url: 'https://gigflow-kn78.onrender.com/api', description: 'Production' },
  ],
  components: {
    securitySchemes: {
      bearerAuth: {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
      },
      sessionCookie: {
        type: 'apiKey',
        in: 'cookie',
        name: 'gigflow_session',
        description: 'HttpOnly cookie set by login/register. Requests that change data must also send an Origin header on the allow-list.',
      },
    },
    schemas: {
      User: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          name: { type: 'string', example: 'Agniva Mukherjee' },
          email: { type: 'string', example: 'admin@gigflow.com' },
          role: { type: 'string', enum: ['admin', 'sales'] },
        },
      },
      Lead: {
        type: 'object',
        properties: {
          _id: { type: 'string' },
          name: { type: 'string', example: 'Priya Sharma' },
          email: { type: 'string', example: 'priya@example.com' },
          status: { type: 'string', description: 'Key of a configured pipeline stage (see /stages). Defaults to the first open stage.' },
          stageEnteredAt: { type: 'string', format: 'date-time', description: 'When the lead entered its current stage; drives ageing.' },
          source: { type: 'string', enum: ['Website', 'Instagram', 'Referral'] },
          notes: { type: 'string' },
          createdBy: { type: 'string' },
          assignedTo: { type: 'string', nullable: true, description: 'User id. Sales users may only assign to themselves.' },
          deletedAt: { type: 'string', format: 'date-time', nullable: true, description: 'Set when the lead is in the trash (soft delete).' },
          createdAt: { type: 'string', format: 'date-time' },
          updatedAt: { type: 'string', format: 'date-time' },
        },
      },
      Activity: {
        type: 'object',
        properties: {
          _id: { type: 'string' },
          lead: { type: 'string' },
          actor: { type: 'string' },
          action: {
            type: 'string',
            enum: ['created', 'status_changed', 'assigned', 'updated', 'deleted', 'restored', 'note_added', 'task_added', 'task_completed'],
          },
          message: { type: 'string', example: 'Status changed from "New" to "Contacted"' },
          createdAt: { type: 'string', format: 'date-time' },
        },
      },
      Stage: {
        type: 'object',
        properties: {
          _id: { type: 'string' },
          key: { type: 'string', description: 'Immutable identifier stored in Lead.status.' },
          label: { type: 'string', maxLength: 30 },
          order: { type: 'integer' },
          color: { type: 'string', enum: ['slate', 'blue', 'amber', 'green', 'purple', 'red', 'teal', 'pink'] },
          kind: { type: 'string', enum: ['open', 'won', 'lost'], description: 'won/lost stages are closed outcomes and feed win-rate.' },
        },
      },
      Task: {
        type: 'object',
        description: 'A follow-up reminder on a lead. Reminders are in-app only (not emailed).',
        properties: {
          _id: { type: 'string' },
          lead: { type: 'string' },
          title: { type: 'string', maxLength: 200 },
          notes: { type: 'string', maxLength: 500 },
          dueAt: { type: 'string', format: 'date-time' },
          assignedTo: { type: 'string' },
          createdBy: { type: 'string' },
          completedAt: { type: 'string', format: 'date-time', nullable: true },
        },
      },
      ApiError: {
        type: 'object',
        properties: {
          success: { type: 'boolean', example: false },
          message: { type: 'string' },
        },
      },
    },
  },
  security: [{ bearerAuth: [] }, { sessionCookie: [] }],
  paths: {
    '/auth/register': {
      post: {
        tags: ['Auth'],
        summary: 'Register a new user',
        description: 'Always creates a `sales` account; the role cannot be chosen by the client.',
        security: [],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['name', 'email', 'password'],
                properties: {
                  name: { type: 'string' },
                  email: { type: 'string' },
                  password: { type: 'string', minLength: 6 },
                },
              },
            },
          },
        },
        responses: {
          '201': { description: 'User created, returns JWT' },
          '409': { description: 'Email already registered' },
        },
      },
    },
    '/auth/login': {
      post: {
        tags: ['Auth'],
        summary: 'Login: returns the JWT and also sets the HttpOnly session cookie',
        security: [],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['email', 'password'],
                properties: {
                  email: { type: 'string' },
                  password: { type: 'string' },
                },
              },
            },
          },
        },
        responses: {
          '200': { description: 'Login successful, returns JWT + user' },
          '401': { description: 'Invalid credentials' },
        },
      },
    },
    '/sample-data': {
      get: {
        tags: ['Sample data'],
        summary: 'Is sample data enabled on this server, and how many sample leads does the caller have?',
        responses: { '200': { description: '{ enabled, loaded }' }, '401': { description: 'Not authenticated' } },
      },
      post: {
        tags: ['Sample data'],
        summary: 'Load an example pipeline (leads, follow-ups, history) into the caller\'s own workspace',
        responses: {
          '201': { description: 'Counts of what was created' },
          '404': { description: 'Sample data is not enabled (ENABLE_SAMPLE_DATA)' },
          '409': { description: 'Already loaded' },
        },
      },
      delete: {
        tags: ['Sample data'],
        summary: 'Remove the caller\'s sample data (and only that)',
        responses: { '200': { description: 'Counts of what was removed' }, '404': { description: 'Sample data is not enabled' } },
      },
    },
    '/auth/logout': {
      post: {
        tags: ['Auth'],
        summary: 'Clear the session cookie (a bearer token itself stays valid until it expires)',
        security: [],
        responses: { '200': { description: 'Cookie cleared' } },
      },
    },
    '/auth/me': {
      get: {
        tags: ['Auth'],
        summary: 'Get the current authenticated user',
        responses: { '200': { description: 'Current user' }, '401': { description: 'Not authenticated' } },
      },
    },
    '/leads': {
      get: {
        tags: ['Leads'],
        summary: 'List leads with filters, search, sort, and pagination',
        parameters: [
          { name: 'page', in: 'query', schema: { type: 'integer', default: 1 } },
          { name: 'limit', in: 'query', schema: { type: 'integer', default: 10 } },
          { name: 'status', in: 'query', schema: { type: 'string', enum: ['New', 'Contacted', 'Qualified', 'Lost'] } },
          { name: 'source', in: 'query', schema: { type: 'string', enum: ['Website', 'Instagram', 'Referral'] } },
          { name: 'search', in: 'query', schema: { type: 'string' }, description: 'Matches name or email' },
          { name: 'sort', in: 'query', schema: { type: 'string', enum: ['latest', 'oldest'] } },
        ],
        responses: { '200': { description: 'Paginated list of leads' } },
      },
      post: {
        tags: ['Leads'],
        summary: 'Create a new lead',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/Lead' },
            },
          },
        },
        responses: { '201': { description: 'Lead created' }, '400': { description: 'Validation error' } },
      },
    },
    '/leads/{id}': {
      get: {
        tags: ['Leads'],
        summary: 'Get a single lead by ID',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { '200': { description: 'Lead found' }, '404': { description: 'Lead not found, or not one you may see (the two look identical)' } },
      },
      put: {
        tags: ['Leads'],
        summary: 'Update a lead (status, assignment, notes, etc.)',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { '200': { description: 'Lead updated' }, '403': { description: 'You can see this lead but may not change it' }, '404': { description: 'Lead not found, or not one you may see' } },
      },
      delete: {
        tags: ['Leads'],
        summary: 'Move a lead to the trash (soft delete)',
        description: 'Admin or the lead creator only. History is preserved; restore with POST /leads/{id}/restore.',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: {
          '200': { description: 'Lead moved to trash' },
          '403': { description: 'You can see this lead but may not delete it' },
          '404': { description: 'Lead not found, or not one you may see' },
          '409': { description: 'Already in trash' },
        },
      },
    },
    '/users': {
      get: {
        tags: ['Users'],
        summary: 'List users the caller may assign leads to',
        description:
          'Powers the assignee picker. An admin gets every user; a sales user gets only themselves, matching the rule that sales users may assign leads only to themselves. Returns `_id`, `name`, `email` and `role` only (never a password hash), capped at 200. Role is re-read from the database on every request.',
        responses: {
          '200': { description: 'Eligible assignees, sorted by name' },
          '401': { description: 'Missing or invalid token' },
        },
      },
    },
    '/stages': {
      get: {
        tags: ['Stages'],
        summary: 'List pipeline stages in order',
        description: 'Any signed-in user. Creates the default stages (New, Contacted, Qualified, Won, Lost) on first use.',
        responses: { '200': { description: 'Ordered stages' } },
      },
      post: {
        tags: ['Stages'],
        summary: 'Create a stage (admin)',
        requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['label'], properties: { label: { type: 'string' }, color: { type: 'string' }, kind: { type: 'string', enum: ['open', 'won', 'lost'] } } } } } },
        responses: { '201': { description: 'Stage created' }, '403': { description: 'Admin only' }, '409': { description: 'Duplicate name or 12-stage limit' } },
      },
    },
    '/stages/order': {
      put: {
        tags: ['Stages'],
        summary: 'Reorder stages (admin)',
        description: 'Body `{ keys: [...] }` must list every existing stage key exactly once.',
        responses: { '200': { description: 'Reordered stages' }, '400': { description: 'Not a full permutation' } },
      },
    },
    '/stages/{id}': {
      put: {
        tags: ['Stages'],
        summary: 'Edit a stage label, colour or kind (admin)',
        description: 'The key is immutable. The pipeline must keep at least one open stage.',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { '200': { description: 'Stage updated' }, '409': { description: 'Name clash, or would remove the last open stage' } },
      },
      delete: {
        tags: ['Stages'],
        summary: 'Delete a stage (admin)',
        description: 'Refused with 409 while any lead (including trashed ones) is in the stage, or if it is the last open stage.',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { '200': { description: 'Stage deleted' }, '409': { description: 'Stage in use' } },
      },
    },
    '/leads/{id}/tasks': {
      get: {
        tags: ['Tasks'],
        summary: "List a lead's follow-ups",
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { '200': { description: 'Follow-ups, open first' }, '404': { description: 'Lead not visible to you' } },
      },
      post: {
        tags: ['Tasks'],
        summary: 'Add a follow-up to a lead',
        description: 'Requires edit rights on a live lead. Sales users can only assign to themselves; admins can assign to anyone who can see the lead.',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['title', 'dueAt'], properties: { title: { type: 'string' }, dueAt: { type: 'string', format: 'date-time' }, notes: { type: 'string' }, assignedTo: { type: 'string' } } } } } },
        responses: { '201': { description: 'Follow-up created' }, '409': { description: 'Lead is in the trash' } },
      },
    },
    '/tasks': {
      get: {
        tags: ['Tasks'],
        summary: 'List follow-ups',
        description: 'state: open | overdue | today | upcoming | done | all. The three open buckets never overlap: overdue = due before now, today = due from now to the end of the viewer\'s day, upcoming = due after that. `today` needs dayStart and dayEnd, `upcoming` needs dayEnd (the client supplies its own local-day bounds). `done` is newest completion first. scope=all is admin-only. Tasks on leads you cannot see are never returned.',
        parameters: [
          { name: 'state', in: 'query', schema: { type: 'string', enum: ['open', 'overdue', 'today', 'upcoming', 'done', 'all'] } },
          { name: 'scope', in: 'query', schema: { type: 'string', enum: ['mine', 'all'] } },
          { name: 'dayStart', in: 'query', schema: { type: 'string', format: 'date-time' } },
          { name: 'dayEnd', in: 'query', schema: { type: 'string', format: 'date-time' } },
        ],
        responses: { '200': { description: 'Follow-ups' }, '403': { description: 'scope=all as a non-admin' } },
      },
    },
    '/tasks/summary': {
      get: {
        tags: ['Tasks'],
        summary: 'Counts for the sidebar badge: open, overdue, dueToday, upcoming (open = overdue + dueToday + upcoming)',
        parameters: [{ name: 'dayEnd', in: 'query', schema: { type: 'string', format: 'date-time' } }],
        responses: { '200': { description: 'Counts' } },
      },
    },
    '/tasks/{id}': {
      put: { tags: ['Tasks'], summary: 'Edit a follow-up', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Updated' } } },
      delete: { tags: ['Tasks'], summary: 'Delete a follow-up', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Deleted' } } },
    },
    '/tasks/{id}/complete': {
      post: { tags: ['Tasks'], summary: 'Mark a follow-up done', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Completed' } } },
    },
    '/tasks/{id}/reopen': {
      post: { tags: ['Tasks'], summary: 'Reopen a completed follow-up', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Reopened' } } },
    },
    '/analytics/overview': {
      get: {
        tags: ['Analytics'],
        summary: 'Funnel, win rate, source performance and lead ageing',
        description: 'Computed from the leads you may see. Current-state metrics (where leads are now), not a cohort funnel. Capped at 20,000 leads; `truncated` says so.',
        responses: { '200': { description: 'Overview' } },
      },
    },
    '/analytics/team': {
      get: { tags: ['Analytics'], summary: 'Per-person results (admin)', responses: { '200': { description: 'Team rows' }, '403': { description: 'Admin only' } } },
    },
    '/ai/status': {
      get: { tags: ['AI Copilot'], summary: 'Is the Copilot on, which engine runs it (built-in rule-based assistant, Claude, or none), and how much of your daily token budget is used', responses: { '200': { description: 'enabled, provider (builtin | anthropic | none), model, dailyTokenLimit, tokensUsedToday' } } },
    },
    '/ai/chat': {
      post: {
        tags: ['AI Copilot'],
        summary: 'Ask the Copilot about your pipeline',
        description:
          'Runs a bounded tool loop under YOUR permissions. Read tools search leads, show a lead or its activity, report pipeline metrics and list overdue follow-ups. The Copilot can draft a follow-up email (returned as text, never sent) and PROPOSE a follow-up task; a proposal does nothing until you approve it via /ai/actions/{id}/approve. It cannot send email or delete anything. `history` is plain text only, alternating user/assistant, starting with user. Lead text is treated as untrusted data. Rate-limited per user; subject to a rolling daily token cap.',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['message'],
                properties: {
                  message: { type: 'string', maxLength: 2000 },
                  history: { type: 'array', maxItems: 20, items: { type: 'object', required: ['role', 'content'], properties: { role: { type: 'string', enum: ['user', 'assistant'] }, content: { type: 'string', maxLength: 4000 } } } },
                },
              },
            },
          },
        },
        responses: {
          '200': { description: 'answer, outcome, trace (tool names only), drafts, pendingActions, usage' },
          '400': { description: 'Invalid body or history' },
          '429': { description: 'Rate limit or daily token budget reached' },
          '503': { description: 'Copilot not configured on this server' },
        },
      },
    },
    '/ai/actions/pending': {
      get: { tags: ['AI Copilot'], summary: 'Your unexpired proposals waiting for approval', responses: { '200': { description: 'Pending actions' } } },
    },
    '/ai/actions/{id}/approve': {
      post: {
        tags: ['AI Copilot'],
        summary: 'Approve a proposal and carry it out as you',
        description: 'Only the user the proposal was made for can approve it. Permissions are re-checked now, so a lead you lost access to or that was trashed since is refused. Approving twice creates one task.',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { '200': { description: 'Approved; resultId is the created follow-up' }, '404': { description: 'Not found, or not yours' }, '409': { description: 'Already decided' }, '410': { description: 'Expired' } },
      },
    },
    '/ai/actions/{id}/reject': {
      post: { tags: ['AI Copilot'], summary: 'Reject a proposal', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Rejected' }, '404': { description: 'Not found, or not yours' }, '409': { description: 'Already decided' } } },
    },
    '/leads/{id}/score': {
      get: {
        tags: ['Scoring'],
        summary: 'Explainable priority score for one lead',
        description:
          'Deterministic (no AI): base 40 plus five factors (stage, recent activity, time in stage, follow-up, source track record), clamped to 0-100. Every factor carries its points and a reason, and rawScore = base + sum(points). Won/lost leads return applicable=false. It is a prioritisation heuristic, not a probability of winning.',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { '200': { description: 'score, band, factors, nextAction, disclaimer' }, '404': { description: 'Lead not found, not one you may see, or in the trash' } },
      },
    },
    '/analytics/priorities': {
      get: {
        tags: ['Scoring'],
        summary: 'Top open leads by score (only leads you may see)',
        description: 'Same scoring as /leads/{id}/score. Source win-rates use only closed leads you can see. Considers at most 5,000 leads; `truncated` says so.',
        parameters: [{ name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 20, default: 5 } }],
        responses: { '200': { description: 'leads[] with scores, scoredCount, truncated' }, '400': { description: 'Invalid limit' } },
      },
    },
    '/leads/{id}/restore': {
      post: {
        tags: ['Leads'],
        summary: 'Restore a lead from the trash',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: {
          '200': { description: 'Lead restored' },
          '403': { description: 'You can see this lead but may not restore it' },
          '404': { description: 'Lead not found, or not one you may see' },
          '409': { description: 'Lead is not in the trash' },
        },
      },
    },
    '/leads/trash': {
      get: {
        tags: ['Leads'],
        summary: 'List soft-deleted leads you may restore',
        responses: { '200': { description: 'Paginated list of trashed leads' } },
      },
    },
    '/leads/{id}/activity': {
      get: {
        tags: ['Leads'],
        summary: "Get a lead's audit trail / activity timeline",
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { '200': { description: 'List of activity entries, newest first' } },
      },
    },
    '/leads/bulk-import': {
      post: {
        tags: ['Leads'],
        summary: 'Bulk-create leads from parsed CSV rows',
        description:
          'Accepts up to 500 rows. Each row is validated independently — invalid rows are skipped and reported, valid rows are created. Rate-limited to 10 requests/hour.',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  rows: {
                    type: 'array',
                    items: {
                      type: 'object',
                      properties: {
                        name: { type: 'string' },
                        email: { type: 'string' },
                        status: { type: 'string' },
                        source: { type: 'string' },
                        notes: { type: 'string' },
                      },
                    },
                  },
                },
              },
            },
          },
        },
        responses: { '201': { description: 'Rows imported, with per-row error report' } },
      },
    },
    '/leads/stats': {
      get: {
        tags: ['Leads'],
        summary: 'Dashboard stats — totals by status and source',
        responses: { '200': { description: 'Aggregated stats' } },
      },
    },
    '/leads/export/csv': {
      get: {
        tags: ['Leads'],
        summary: 'Export leads matching the current filters as CSV',
        responses: { '200': { description: 'CSV file stream' } },
      },
    },
  },
};

export const swaggerSpec = definition;
