import { describe, it, expect } from "vitest";
import { createTestBusiness } from "./helpers/supabase-test-client";

describe("row-level security", () => {
  it("prevents one business from reading another business's customers", async () => {
    const bizA = await createTestBusiness();
    const bizB = await createTestBusiness();

    const { data: customer, error: insertError } = await bizA.userClient
      .from("customers")
      .insert({ business_id: bizA.business.id, name: "A's Customer" })
      .select()
      .single();
    expect(insertError).toBeNull();

    const { data: leaked, error: selectError } = await bizB.userClient
      .from("customers")
      .select("*")
      .eq("id", customer!.id);

    expect(selectError).toBeNull();
    expect(leaked).toEqual([]);
  });

  it("prevents inserting a customer under a business you don't own", async () => {
    const bizA = await createTestBusiness();
    const bizB = await createTestBusiness();

    const { error } = await bizB.userClient
      .from("customers")
      .insert({ business_id: bizA.business.id, name: "Hostile insert" });

    expect(error).not.toBeNull();
  });
});
