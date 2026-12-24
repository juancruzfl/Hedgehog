import { NextResponse, type NextRequest } from "next/server";
import { getNanoHoldings } from "@/lib/holdings/nano";

export async function GET(req: NextRequest) {
  const address = req.nextUrl.searchParams.get("address")?.trim() ?? "";
  try {
    return NextResponse.json({ holdings: await getNanoHoldings(address) });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
