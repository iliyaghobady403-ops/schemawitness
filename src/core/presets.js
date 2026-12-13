export const USER_V1 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  title: "CreateUser (v1)",
  type: "object",
  required: ["age"],
  properties: {
    name: { type: "string", maxLength: 80 },
    age: { type: "integer", minimum: 13 },
    plan: { type: "string", enum: ["free", "pro", "legacy"] },
    email: { type: "string" },
    zip: { type: "string" },
    tags: { type: "array", items: { type: "string" }, maxItems: 10 },
    referrer: { type: ["string", "null"] },
    score: { type: "number" },
  },
};
export const USER_V2 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  title: "CreateUser (v2)",
  type: "object",
  required: ["age", "country"],
  additionalProperties: false,
  properties: {
    name: { type: "string", maxLength: 40 },
    age: { type: "integer", minimum: 18 },
    plan: { type: "string", enum: ["free", "pro", "team"] },
    email: { type: "string", format: "email" },
    zip: { type: "string", pattern: "^[0-9]{5}$" },
    tags: { type: "array", items: { type: "string", minLength: 2 }, maxItems: 5, uniqueItems: true },
    referrer: { type: "string" },
    score: { type: "integer" },
    country: { type: "string", minLength: 2, maxLength: 2 },
    marketingOptIn: { type: "boolean" },
  },
};

export const OAS_V1 = {
  openapi: "3.0.3",
  info: { title: "Orders API", version: "1.4.0" },
  paths: {
    "/orders": {
      post: {
        requestBody: { content: { "application/json": { schema: { $ref: "#/components/schemas/NewOrder" } } } },
        responses: { 201: { description: "created", content: { "application/json": { schema: { $ref: "#/components/schemas/Order" } } } } },
      },
    },
    "/orders/{id}/cancel": { post: { responses: { 200: { description: "ok", content: { "application/json": { schema: { $ref: "#/components/schemas/Order" } } } } } } },
  },
  components: {
    schemas: {
      NewOrder: { type: "object", required: ["sku", "quantity"], properties: { sku: { type: "string" }, quantity: { type: "integer", minimum: 1, maximum: 1000 }, currency: { type: "string", enum: ["USD", "EUR", "GBP", "JPY"] }, note: { type: "string", nullable: true }, coupon: { type: "string" } } },
      Order: { type: "object", required: ["id", "status", "total"], properties: { id: { type: "string" }, status: { type: "string", enum: ["pending", "paid", "shipped", "cancelled"] }, total: { type: "number" }, items: { type: "array", items: { type: "string" } } } },
    },
  },
};
export const OAS_V2 = {
  openapi: "3.0.3",
  info: { title: "Orders API", version: "2.0.0" },
  paths: {
    "/orders": {
      post: {
        requestBody: { content: { "application/json": { schema: { $ref: "#/components/schemas/NewOrder" } } } },
        responses: { 201: { description: "created", content: { "application/json": { schema: { $ref: "#/components/schemas/Order" } } } } },
      },
    },
  },
  components: {
    schemas: {
      NewOrder: { type: "object", required: ["sku", "quantity", "customerId"], properties: { sku: { type: "string", pattern: "^[A-Z]{3}-[0-9]{4}$" }, quantity: { type: "integer", minimum: 1, maximum: 100 }, currency: { type: "string", enum: ["USD", "EUR"] }, note: { type: "string" }, coupon: { type: "string" }, customerId: { type: "string", format: "uuid" } } },
      Order: { type: "object", required: ["id", "status", "total"], properties: { id: { type: "string" }, status: { type: "string", enum: ["pending", "paid", "shipped", "cancelled", "refunded"] }, total: { type: ["number", "string"] }, items: { type: "array", items: { type: "string" } } } },
    },
  },
};

export const LLM_SCHEMA = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  title: "InvoiceExtraction",
  type: "object",
  properties: {
    vendor: { type: "string", minLength: 1 },
    invoice_number: { type: "string", pattern: "^INV-[0-9]+$" },
    issued_at: { type: "string", format: "date" },
    total: { type: "number", minimum: 0 },
    currency: { const: "USD" },
    website: { type: "string", format: "uri" },
    line_items: { type: "array", minItems: 1, uniqueItems: true, items: { $ref: "#/$defs/LineItem" } },
    payment: { oneOf: [{ $ref: "#/$defs/Card" }, { $ref: "#/$defs/Wire" }] },
    notes: { type: ["string", "null"] },
  },
  required: ["vendor", "total", "line_items"],
  $defs: {
    LineItem: { type: "object", properties: { description: { type: "string" }, quantity: { type: "integer", minimum: 1 }, unit_price: { type: "number" } }, required: ["description", "quantity"] },
    Card: { type: "object", properties: { kind: { const: "card" }, last4: { type: "string", pattern: "^[0-9]{4}$" } }, required: ["kind", "last4"], additionalProperties: false },
    Wire: { type: "object", properties: { kind: { const: "wire" }, iban: { type: "string" } }, required: ["kind", "iban"] },
  },
};

export const PRESETS = [
  { id: "user", key: "1", name: "API schema v1 → v2", v1: USER_V1, v2: USER_V2, tab: "breaking" },
  { id: "openapi", key: "2", name: "OpenAPI breaking upgrade", v1: OAS_V1, v2: OAS_V2, tab: "breaking" },
  { id: "llm", key: "3", name: "LLM strict-mode audit", v1: LLM_SCHEMA, v2: LLM_SCHEMA, tab: "llm" },
];
