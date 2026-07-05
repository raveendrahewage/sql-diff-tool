import { NextRequest, NextResponse } from 'next/server';
import { executeScript } from '@/lib/db';

export const POST = async (req: NextRequest) => {
  try {
    const { connectionString, script } = await req.json();

    if (!connectionString) {
      return NextResponse.json({ error: 'Connection string is required' }, { status: 400 });
    }

    if (!script || !script.trim()) {
      return NextResponse.json({ error: 'SQL script is required' }, { status: 400 });
    }

    const result = await executeScript(connectionString, script);

    if (result.success) {
      return NextResponse.json({ success: true });
    } else {
      return NextResponse.json({ error: result.error || 'Failed to execute script' }, { status: 500 });
    }
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Error processing request' }, { status: 500 });
  }
}
