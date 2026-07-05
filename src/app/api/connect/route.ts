import { NextRequest, NextResponse } from 'next/server';
import { testConnection } from '@/lib/db';

export const POST = async (req: NextRequest) => {
  try {
    const { connectionString1, connectionString2 } = await req.json();

    if (!connectionString1 || !connectionString2) {
      return NextResponse.json({ error: 'Both connection strings are required' }, { status: 400 });
    }

    const [test1, test2] = await Promise.all([
      testConnection(connectionString1),
      testConnection(connectionString2),
    ]);

    return NextResponse.json({
      db1: test1,
      db2: test2,
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Error processing request' }, { status: 500 });
  }
}
