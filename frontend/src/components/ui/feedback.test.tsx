import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ApiError } from "../../api/client";
import { ErrorState } from "./feedback";

function conflict(code: string, requestId?: string): ApiError {
  return new ApiError({
    status: 409,
    code,
    category: "CONFLICT",
    message: "Nessuno snapshot valido disponibile: acquisire la collezione.",
    retryable: false,
    requestId,
  });
}

describe("ErrorState", () => {
  it("dice la causa del conflitto invece del generico 'operazione in corso'", () => {
    const html = renderToStaticMarkup(
      <ErrorState error={conflict("SNAPSHOT_INVALID", "req_abc")} />,
    );
    expect(html).toContain("Nessuno snapshot valido");
    expect(html).toContain("acquisiscila dalla sua pagina");
    // Il codice dell'envelope resta a video per il supporto.
    expect(html).toContain("SNAPSHOT_INVALID");
    expect(html).toContain("req_abc");
    expect(html).not.toContain("Operazione già in corso");
  });

  it("tiene il testo generico quando il codice non ha un testo dedicato", () => {
    const html = renderToStaticMarkup(<ErrorState error={conflict("COLLECTION_EXISTS")} />);
    expect(html).toContain("Operazione già in corso");
    expect(html).toContain("COLLECTION_EXISTS");
  });
});
