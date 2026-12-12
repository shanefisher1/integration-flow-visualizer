import type { Mapping, Scenario } from './types'

/**
 * Example scenario: a webinar sign-up becomes a lead, is converted by a sales rep,
 * goes to contract, and lands in the ERP as a customer and sales order.
 * Product names are examples of each system type; all values are sample data.
 */
export const leadConversion: Scenario = {
  id: 'lead-to-order',
  name: 'Lead to order',
  summary:
    'A webinar sign-up becomes a lead, a sales rep converts it, the contract is signed, and the ERP creates the customer and order.',

  concepts: [
    { id: 'person', name: 'Person', color: '#0e9384', icon: 'person', description: 'A human buyer or contact' },
    { id: 'company', name: 'Company', color: '#2f6fde', icon: 'company', description: 'The buying organization' },
    { id: 'deal', name: 'Deal', color: '#d98a06', icon: 'deal', description: 'What is being sold, and for how much' },
    { id: 'agreement', name: 'Agreement', color: '#c8371e', icon: 'agreement', description: 'The signed contract' },
  ],

  participants: [
    { id: 'buyer', name: 'Buyer', detail: 'Prospect at Acme Corp', kind: 'person', at: [90, 120] },
    { id: 'rep', name: 'Sales rep', detail: 'Account executive', kind: 'person', at: [90, 440] },
    { id: 'mkt', name: 'Marketing', detail: 'e.g. Marketo', kind: 'app', at: [350, 120] },
    { id: 'crm', name: 'CRM', detail: 'e.g. Salesforce', kind: 'app', at: [350, 440] },
    { id: 'ipaas', name: 'Integration hub', detail: 'e.g. MuleSoft', kind: 'middleware', at: [620, 280] },
    { id: 'clm', name: 'Contracts', detail: 'e.g. DocuSign CLM', kind: 'app', at: [890, 120] },
    { id: 'erp', name: 'ERP', detail: 'e.g. NetSuite', kind: 'app', at: [890, 440] },
  ],

  entities: [
    {
      id: 'mkt.Person', systemId: 'mkt', name: 'Person', conceptId: 'person', pos: [0, 0],
      fields: [
        { name: 'Id', key: 'pk' }, { name: 'Email', type: 'email' }, { name: 'First name' }, { name: 'Last name' },
        { name: 'Company' }, { name: 'Source' }, { name: 'Score', type: 'number' }, { name: 'Lifecycle' },
        { name: 'CRM lead id', key: 'xref', ref: 'crm.Lead' },
        { name: 'CRM contact id', key: 'xref', ref: 'crm.Contact' },
      ],
    },
    {
      id: 'crm.Lead', systemId: 'crm', name: 'Lead', conceptId: 'person', pos: [0, 1],
      fields: [
        { name: 'Id', key: 'pk' }, { name: 'Name' }, { name: 'Email', type: 'email' }, { name: 'Company' },
        { name: 'Lead source' }, { name: 'Status' }, { name: 'Owner' },
        { name: 'Marketing id', key: 'xref', ref: 'mkt.Person' },
        { name: 'Converted contact', key: 'fk', ref: 'crm.Contact' },
        { name: 'Converted account', key: 'fk', ref: 'crm.Account' },
        { name: 'Converted opportunity', key: 'fk', ref: 'crm.Opportunity' },
      ],
    },
    {
      id: 'crm.Account', systemId: 'crm', name: 'Account', conceptId: 'company', pos: [1, 0],
      fields: [
        { name: 'Id', key: 'pk' }, { name: 'Name' }, { name: 'Industry' },
        { name: 'ERP customer no', key: 'xref', ref: 'erp.Customer' },
      ],
    },
    {
      id: 'crm.Contact', systemId: 'crm', name: 'Contact', conceptId: 'person', pos: [1, 1],
      fields: [
        { name: 'Id', key: 'pk' }, { name: 'Name' }, { name: 'Email', type: 'email' },
        { name: 'Account', key: 'fk', ref: 'crm.Account' },
      ],
    },
    {
      id: 'crm.Opportunity', systemId: 'crm', name: 'Opportunity', conceptId: 'deal', pos: [2, 0],
      fields: [
        { name: 'Id', key: 'pk' }, { name: 'Name' }, { name: 'Stage' }, { name: 'Amount', type: 'currency' },
        { name: 'Account', key: 'fk', ref: 'crm.Account' },
        { name: 'Primary contact', key: 'fk', ref: 'crm.Contact' },
      ],
    },
    {
      id: 'crm.Contract', systemId: 'crm', name: 'Contract', conceptId: 'agreement', pos: [2, 1],
      fields: [
        { name: 'Id', key: 'pk' }, { name: 'Status' }, { name: 'Start date', type: 'date' },
        { name: 'Account', key: 'fk', ref: 'crm.Account' },
        { name: 'Opportunity', key: 'fk', ref: 'crm.Opportunity' },
        { name: 'CLM agreement id', key: 'xref', ref: 'clm.Agreement' },
      ],
    },
    {
      id: 'clm.Agreement', systemId: 'clm', name: 'Agreement', conceptId: 'agreement', pos: [0, 0],
      fields: [
        { name: 'Id', key: 'pk' }, { name: 'Counterparty' }, { name: 'Value', type: 'currency' }, { name: 'Status' },
        { name: 'Signer email' },
        { name: 'CRM opportunity id', key: 'xref', ref: 'crm.Opportunity' },
      ],
    },
    {
      id: 'erp.Customer', systemId: 'erp', name: 'Customer', conceptId: 'company', pos: [0, 0],
      fields: [
        { name: 'Customer no', key: 'pk' }, { name: 'Name' }, { name: 'Terms' },
        { name: 'CRM account id', key: 'xref', ref: 'crm.Account' },
      ],
    },
    {
      id: 'erp.SalesOrder', systemId: 'erp', name: 'Sales order', conceptId: 'deal', pos: [1, 0],
      fields: [
        { name: 'Order no', key: 'pk' }, { name: 'Amount', type: 'currency' }, { name: 'Status' },
        { name: 'Customer', key: 'fk', ref: 'erp.Customer' },
        { name: 'CRM opportunity id', key: 'xref', ref: 'crm.Opportunity' },
      ],
    },
  ],

  steps: [
    {
      id: 's1', from: 'buyer', to: 'mkt', via: 'human', label: 'Signs up for webinar',
      narration: 'Jane at Acme fills in a webinar form. Marketing creates a Person record for her.',
      ops: [{
        op: 'create', rec: 'p1', entity: 'mkt.Person', values: {
          Id: 'MKT-4471', Email: 'jane@acme.com', 'First name': 'Jane', 'Last name': 'Rivera',
          Company: 'Acme Corp', Source: 'Webinar', Lifecycle: 'Subscriber',
        },
      }],
    },
    {
      id: 's2', from: 'mkt', to: 'mkt', via: 'internal', label: 'Scores the person',
      narration: 'Marketing scores Jane on her activity. She passes the threshold and becomes a marketing-qualified lead.',
      ops: [{ op: 'update', rec: 'p1', values: { Score: '85', Lifecycle: 'MQL' } }],
    },
    {
      id: 's3', from: 'mkt', to: 'crm', via: 'api', label: 'Sends qualified lead',
      narration: 'The marketing sync pushes Jane to the CRM as a Lead and remembers the CRM id it got back.',
      ops: [
        {
          op: 'create', rec: 'l1', entity: 'crm.Lead', values: {
            Id: '00Q-8812', Name: 'Jane Rivera', Email: 'jane@acme.com', Company: 'Acme Corp',
            'Lead source': 'Webinar', Status: 'Open', 'Marketing id': { ref: 'p1' },
          },
        },
        { op: 'update', rec: 'p1', values: { 'CRM lead id': { ref: 'l1' } } },
      ],
    },
    {
      id: 's4', from: 'crm', to: 'rep', via: 'human', label: 'Assigns lead to rep',
      narration: 'Assignment rules route the lead to a sales rep, who gets a notification.',
      ops: [{ op: 'update', rec: 'l1', values: { Owner: 'Sam Lee' } }],
    },
    {
      id: 's5', from: 'rep', to: 'crm', via: 'human', label: 'Converts the lead',
      narration: 'After a discovery call, the rep converts the lead. The CRM splits it into an Account, a Contact and an Opportunity.',
      ops: [
        { op: 'create', rec: 'a1', entity: 'crm.Account', values: { Id: '001-3390', Name: 'Acme Corp', Industry: 'Manufacturing' } },
        { op: 'create', rec: 'c1', entity: 'crm.Contact', values: { Id: '003-5521', Name: 'Jane Rivera', Email: 'jane@acme.com', Account: { ref: 'a1' } } },
        {
          op: 'create', rec: 'o1', entity: 'crm.Opportunity', values: {
            Id: '006-7710', Name: 'Acme platform deal', Stage: 'Discovery',
            Account: { ref: 'a1' }, 'Primary contact': { ref: 'c1' },
          },
        },
        {
          op: 'update', rec: 'l1', values: {
            Status: 'Converted', 'Converted contact': { ref: 'c1' },
            'Converted account': { ref: 'a1' }, 'Converted opportunity': { ref: 'o1' },
          },
        },
      ],
    },
    {
      id: 's6', from: 'crm', to: 'mkt', via: 'api', label: 'Syncs contact back',
      narration: 'The CRM tells Marketing that Jane is now a Contact, so nurture emails stop and her lifecycle moves on.',
      ops: [{ op: 'update', rec: 'p1', values: { 'CRM contact id': { ref: 'c1' }, Lifecycle: 'Opportunity' } }],
    },
    {
      id: 's7', from: 'rep', to: 'crm', via: 'human', label: 'Prices the deal',
      narration: 'The rep sends a proposal and records the amount. The opportunity moves to Contracting.',
      ops: [{ op: 'update', rec: 'o1', values: { Amount: '$48,000', Stage: 'Contracting' } }],
    },
    {
      id: 's8', from: 'crm', to: 'ipaas', via: 'event', label: 'Deal ready for contract',
      narration: 'The stage change fires an event that the integration hub is listening for. The hub stores nothing; it only moves and reshapes data.',
      ops: [], carries: ['deal'],
    },
    {
      id: 's9', from: 'ipaas', to: 'clm', via: 'api', label: 'Creates agreement',
      narration: 'The hub creates a draft Agreement in the contracts system, filled from the Account, Contact and Opportunity.',
      ops: [{
        op: 'create', rec: 'g1', entity: 'clm.Agreement', values: {
          Id: 'AGR-2093', Counterparty: 'Acme Corp', Value: '$48,000', Status: 'Out for signature',
          'Signer email': 'jane@acme.com', 'CRM opportunity id': { ref: 'o1' },
        },
      }],
    },
    {
      id: 's10', from: 'buyer', to: 'clm', via: 'human', label: 'Signs the contract',
      narration: 'Jane receives the agreement by email and signs it.',
      ops: [{ op: 'update', rec: 'g1', values: { Status: 'Signed' } }],
    },
    {
      id: 's11', from: 'clm', to: 'ipaas', via: 'event', label: 'Agreement signed',
      narration: 'The contracts system announces the signature to the integration hub.',
      ops: [], carries: ['agreement'],
    },
    {
      id: 's12', from: 'ipaas', to: 'crm', via: 'api', label: 'Closes the deal',
      narration: 'The hub creates an active Contract in the CRM and marks the opportunity Closed Won.',
      ops: [
        {
          op: 'create', rec: 'k1', entity: 'crm.Contract', values: {
            Id: '800-1204', Status: 'Activated', 'Start date': '2027-01-01',
            Account: { ref: 'a1' }, Opportunity: { ref: 'o1' }, 'CLM agreement id': { ref: 'g1' },
          },
        },
        { op: 'update', rec: 'o1', values: { Stage: 'Closed Won' } },
      ],
    },
    {
      id: 's13', from: 'ipaas', to: 'erp', via: 'api', label: 'Creates customer',
      narration: 'The hub creates Acme as a Customer in the ERP, keeping the CRM account id so the two stay matched.',
      ops: [{
        op: 'create', rec: 'e1', entity: 'erp.Customer', values: {
          'Customer no': 'C-10482', Name: 'Acme Corp', Terms: 'Net 30', 'CRM account id': { ref: 'a1' },
        },
      }],
    },
    {
      id: 's14', from: 'ipaas', to: 'erp', via: 'api', label: 'Creates sales order',
      narration: 'The hub creates a Sales order for the deal amount under the new customer.',
      ops: [{
        op: 'create', rec: 'so1', entity: 'erp.SalesOrder', values: {
          'Order no': 'SO-55017', Amount: '$48,000', Status: 'Pending fulfilment',
          Customer: { ref: 'e1' }, 'CRM opportunity id': { ref: 'o1' },
        },
      }],
    },
    {
      id: 's15', from: 'erp', to: 'ipaas', via: 'api', label: 'Returns customer no',
      narration: 'The ERP replies with the new customer number.',
      ops: [], carries: ['company'],
    },
    {
      id: 's16', from: 'ipaas', to: 'crm', via: 'api', label: 'Stamps ERP number',
      narration: 'The hub writes the ERP customer number onto the CRM Account. Now each system can find the other’s record.',
      ops: [{ op: 'update', rec: 'a1', values: { 'ERP customer no': { ref: 'e1' } } }],
    },
  ],
  mappings: [
    // Marketing to CRM: the lead sync
    ...map('s3', 'mkt.Person', 'crm.Lead', [
      ['Email', 'Email'], ['First name', 'Name', 'First name + " " + Last name'], ['Company', 'Company'],
      ['Source', 'Lead source', 'Map picklist: Webinar to Webinar, Trade show to Event'], ['Id', 'Marketing id'],
    ]),
    ...map('s3', 'crm.Lead', 'mkt.Person', [['Id', 'CRM lead id']]),
    // Lead conversion inside the CRM
    ...map('s5', 'crm.Lead', 'crm.Account', [['Company', 'Name']]),
    ...map('s5', 'crm.Lead', 'crm.Contact', [['Name', 'Name'], ['Email', 'Email']]),
    ...map('s5', 'crm.Lead', 'crm.Opportunity', [['Company', 'Name', 'Company + " platform deal"']]),
    ...map('s6', 'crm.Contact', 'mkt.Person', [['Id', 'CRM contact id']]),
    // CRM to contracts
    ...map('s9', 'crm.Account', 'clm.Agreement', [['Name', 'Counterparty']]),
    ...map('s9', 'crm.Opportunity', 'clm.Agreement', [['Amount', 'Value'], ['Id', 'CRM opportunity id']]),
    ...map('s9', 'crm.Contact', 'clm.Agreement', [['Email', 'Signer email']]),
    // Contracts back to CRM
    ...map('s12', 'clm.Agreement', 'crm.Contract', [['Id', 'CLM agreement id'], ['Status', 'Status', 'Signed becomes Activated']]),
    // CRM to ERP
    ...map('s13', 'crm.Account', 'erp.Customer', [['Name', 'Name'], ['Id', 'CRM account id']]),
    ...map('s14', 'crm.Opportunity', 'erp.SalesOrder', [['Amount', 'Amount'], ['Id', 'CRM opportunity id']]),
    ...map('s16', 'erp.Customer', 'crm.Account', [['Customer no', 'ERP customer no']]),
  ],
}

function map(stepId: string, source: string, target: string, pairs: [string, string, string?][]): Mapping[] {
  return pairs.map(([sf, tf, rule]) => ({
    id: `${stepId}:${source}.${sf}>${target}.${tf}`,
    source: { entity: source, field: sf },
    target: { entity: target, field: tf },
    rule,
    stepId,
  }))
}
