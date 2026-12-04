import { requirePermission } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { CategoriesManager } from './categories-manager';
import type { Category } from '@/lib/types';

export const metadata = { title: 'Task categories' };

export default async function CategoriesPage() {
  await requirePermission('categories.manage');
  const supabase = await createClient();
  const { data } = await supabase.from('task_categories').select('*').order('sort_order');
  return <CategoriesManager categories={(data ?? []) as Category[]} />;
}
