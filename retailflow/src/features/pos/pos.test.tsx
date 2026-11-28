import { describe, expect, it, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Pos } from "./pos";
import { useDemoStore } from "@/store/retail";

describe("Interactive POS", () => {
  beforeEach(() => {
    useDemoStore.getState().reset();
  });

  it("adds a product variant to the cart, updates totals and completes a cash sale", async () => {
    const user = userEvent.setup();
    render(<Pos mode="demo" />);

    const initialOrders = useDemoStore.getState().orders.length;

    // Open product picker for Everyday Cotton Tee
    await user.click(screen.getByRole("button", { name: /Everyday Cotton Tee/i }));
    await user.click(screen.getByRole("button", { name: /Add to cart/i }));

    // Cart total should reflect LKR 2,900 + 8% demo tax = LKR 3,132.00
    expect(screen.getByTestId("cart-total")).toHaveTextContent("LKR 3,132.00");

    // Fill exact cash and checkout
    await user.click(screen.getByRole("button", { name: /^Exact$/i }));
    await user.click(screen.getByRole("button", { name: /Charge LKR 3,132\.00/i }));

    // Store orders count should increment by 1 and receipt dialog should open
    expect(useDemoStore.getState().orders.length).toBe(initialOrders + 1);
    expect(await screen.findByText(/Payment complete/i)).toBeInTheDocument();
  });

  it("filters products by category and search query", async () => {
    const user = userEvent.setup();
    render(<Pos mode="demo" />);

    const search = screen.getByLabelText(/Search products/i);
    await user.type(search, "Linen Camp Shirt");

    expect(screen.getByRole("button", { name: /Linen Camp Shirt/i })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Dad Cap/i })).not.toBeInTheDocument();
  });
});
