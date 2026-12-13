import { redirect } from "next/navigation";
import { getCurrentSeller } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { getAppOrigin } from "@/lib/url";
import { CreateProductLinkForm } from "./CreateProductLinkForm";
import { ProductLinkRow } from "./ProductLinkRow";

export default async function SellerProductLinksPage() {
  const seller = await getCurrentSeller();
  if (!seller) redirect("/login");

  const [links, appOrigin] = await Promise.all([
    prisma.productLink.findMany({
      where: { sellerId: seller.id },
      orderBy: { createdAt: "desc" },
      include: { autoReplyRules: true },
    }),
    getAppOrigin(),
  ]);

  return (
    <div className="mx-auto w-full max-w-md space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-slate-900">Product Links</h1>
        <p className="mt-1 text-sm text-slate-500">
          Permanent links for your Instagram/TikTok bio or ads — each buyer visit spawns
          its own protected order. Also used for auto-replying to comments like
          &ldquo;how much&rdquo; or &ldquo;I need this&rdquo;.
        </p>
      </div>

      <section className="rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-900/5">
        <h2 className="text-sm font-semibold text-slate-900">New Product Link</h2>
        <div className="mt-4">
          <CreateProductLinkForm />
        </div>
      </section>

      <section className="space-y-3">
        {links.length === 0 ? (
          <p className="rounded-2xl bg-white p-4 text-center text-sm text-slate-500 shadow-sm ring-1 ring-slate-900/5">
            No product links yet.
          </p>
        ) : (
          links.map((link) => (
            <ProductLinkRow
              key={link.id}
              link={{
                id: link.id,
                slug: link.slug,
                title: link.title,
                itemAmount: link.itemAmount.toString(),
                isActive: link.isActive,
                orderCount: link.orderCount,
              }}
              autoReply={
                link.autoReplyRules[0]
                  ? {
                      replyText: link.autoReplyRules[0].replyText,
                      dmText: link.autoReplyRules[0].dmText,
                    }
                  : null
              }
              buyUrl={`${appOrigin}/buy/${link.slug}`}
            />
          ))
        )}
      </section>
    </div>
  );
}
