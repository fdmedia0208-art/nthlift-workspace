import { NextResponse, type NextRequest } from 'next/server';
import ExcelJS from 'exceljs';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { getSession, can } from '@/lib/session';
import { getReport, reportRange, type ReportKind, type ReportData } from '@/lib/reports';
import { fmt } from '@/lib/dates';
import { toCsv } from '@/lib/utils';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function summaryRows(r: ReportData): [string, string | number][] {
  const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : '—');
  return [
    ['Tasks assigned', r.assigned],
    ['Tasks completed', r.completed],
    ['Pending (now)', r.pending],
    ['Pending review (now)', r.pending_review],
    ['Overdue (now)', r.overdue],
    ['Revision requests', r.revisions],
    ['On-time completion', pct(r.on_time_completed, r.completed)],
    ['Overdue rate (due in period)', pct(r.overdue_in_period, r.due_in_period)],
    ['Weighted creative output', r.weighted_output],
  ];
}

export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!can(session, 'reports.view')) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  const sp = req.nextUrl.searchParams;
  const kind = (['daily', 'weekly', 'monthly'].includes(sp.get('kind') ?? '') ? sp.get('kind') : 'weekly') as ReportKind;
  const format = sp.get('format') ?? 'csv';
  const anchor = reportRange(kind, sp.get('date') ?? '', session.tz).anchor;
  const r = await getReport(kind, anchor, session.tz);
  const tz = session.tz;
  const company = session.settings.company_name;
  const filename = `${company.replace(/\W+/g, '-')}-${kind}-report-${anchor}`;

  const perfHead = ['Employee', 'Assigned', 'Completed', 'Pending', 'Overdue', 'Revision rounds', 'On-time %', 'Avg completion (h)', 'Weighted output'];
  const perfRows = r.performance.map((p) => [p.full_name, p.total_assigned, p.completed, p.pending, p.overdue, p.revision_rounds, p.on_time_pct ?? '', p.avg_completion_hours ?? '', p.weighted_output]);
  const assignedRows = r.assigned_list.map((t) => [t.task_number, t.title, t.client ?? '', t.category, t.status, fmt(t.deadline, tz)]);
  const completedRows = r.completed_list.map((t) => [t.task_number, t.title, t.client ?? '', t.category, fmt(t.done_at, tz), fmt(t.deadline, tz), t.on_time ? 'Yes' : 'No']);
  const overdueRows = r.overdue_list.map((t) => [t.task_number, t.title, t.client ?? '', t.category, t.status, fmt(t.deadline, tz)]);
  const catRows = r.by_category.map((c) => [c.name, c.assigned, c.completed]);
  const clientRows = r.by_client.map((c) => [c.name, c.assigned, c.completed, c.open]);

  if (format === 'csv') {
    const lines: (string | number | null)[][] = [
      [`${company} — ${r.label}`], [`Generated ${fmt(new Date(), tz)} (${tz})`], [],
      ['Summary'], ...summaryRows(r), [],
      ['Employee performance'], perfHead, ...perfRows, [],
      ['Category-wise output'], ['Category', 'Assigned', 'Completed'], ...catRows, [],
      ['Client-wise production'], ['Client', 'Assigned', 'Completed', 'Open'], ...clientRows, [],
      ['Tasks assigned'], ['#', 'Title', 'Client', 'Category', 'Status', 'Deadline'], ...assignedRows, [],
      ['Tasks completed'], ['#', 'Title', 'Client', 'Category', 'Completed at', 'Deadline', 'On time'], ...completedRows, [],
      ['Overdue tasks'], ['#', 'Title', 'Client', 'Category', 'Status', 'Deadline'], ...overdueRows,
    ];
    return new NextResponse('﻿' + toCsv(lines), {
      headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${filename}.csv"` },
    });
  }

  if (format === 'xlsx') {
    const wb = new ExcelJS.Workbook();
    wb.creator = company;
    wb.created = new Date();
    const addSheet = (name: string, head: string[], rows: (string | number | null)[][], title?: string) => {
      const ws = wb.addWorksheet(name);
      if (title) { ws.addRow([title]).font = { bold: true, size: 13 }; ws.addRow([]); }
      const h = ws.addRow(head);
      h.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      h.eachCell((c) => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0B1F4B' } }; });
      rows.forEach((row) => ws.addRow(row));
      ws.columns.forEach((col, i) => { col.width = Math.min(50, Math.max(12, ...[head[i] ?? '', ...rows.map((rw) => String(rw[i] ?? ''))].map((s) => s.length + 2))); });
      return ws;
    };
    addSheet('Summary', ['Metric', 'Value'], summaryRows(r), `${company} — ${r.label}`);
    addSheet('Employees', perfHead, perfRows);
    addSheet('Categories', ['Category', 'Assigned', 'Completed'], catRows);
    addSheet('Clients', ['Client', 'Assigned', 'Completed', 'Open'], clientRows);
    addSheet('Assigned', ['#', 'Title', 'Client', 'Category', 'Status', 'Deadline'], assignedRows);
    addSheet('Completed', ['#', 'Title', 'Client', 'Category', 'Completed at', 'Deadline', 'On time'], completedRows);
    addSheet('Overdue', ['#', 'Title', 'Client', 'Category', 'Status', 'Deadline'], overdueRows);
    const buf = await wb.xlsx.writeBuffer();
    return new NextResponse(buf as ArrayBuffer, {
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="${filename}.xlsx"`,
      },
    });
  }

  if (format === 'pdf') {
    const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
    const navy: [number, number, number] = [11, 31, 75];
    doc.setFillColor(...navy);
    doc.rect(0, 0, doc.internal.pageSize.getWidth(), 56, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(16);
    doc.text(`${company} — ${r.label}`, 32, 35);
    doc.setTextColor(60, 60, 60);
    doc.setFontSize(9);
    doc.text(`Generated ${fmt(new Date(), tz)} (${tz})`, 32, 74);
    const style = { headStyles: { fillColor: navy }, styles: { fontSize: 9, cellPadding: 4 }, margin: { left: 32, right: 32 } };
    let y = 86;
    const section = (title: string, head: string[], body: (string | number | null)[][]) => {
      if (!body.length) return;
      doc.setFontSize(12); doc.setTextColor(11, 31, 75);
      if (y > doc.internal.pageSize.getHeight() - 80) { doc.addPage(); y = 40; }
      doc.text(title, 32, y + 14);
      autoTable(doc, { ...style, startY: y + 20, head: [head], body: body.map((row) => row.map((c) => (c === null ? '' : String(c)))) });
      y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 16;
    };
    section('Summary', ['Metric', 'Value'], summaryRows(r));
    section('Employee performance', perfHead, perfRows);
    section('Category-wise output', ['Category', 'Assigned', 'Completed'], catRows);
    section('Client-wise production', ['Client', 'Assigned', 'Completed', 'Open'], clientRows);
    section('Tasks assigned', ['#', 'Title', 'Client', 'Category', 'Status', 'Deadline'], assignedRows);
    section('Tasks completed', ['#', 'Title', 'Client', 'Category', 'Completed at', 'Deadline', 'On time'], completedRows);
    section('Overdue tasks', ['#', 'Title', 'Client', 'Category', 'Status', 'Deadline'], overdueRows);
    const out = doc.output('arraybuffer');
    return new NextResponse(out, {
      headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="${filename}.pdf"` },
    });
  }

  return NextResponse.json({ error: 'Unknown format' }, { status: 400 });
}
