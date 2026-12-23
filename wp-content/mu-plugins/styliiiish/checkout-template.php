<?php
/**
 * Minimal, self-contained checkout/pay page — served via template_include
 * from styliiiish-checkout-branding.php instead of the active theme's full
 * page template. Deliberately does NOT call get_header()/get_footer(): those
 * pull in the theme's storefront chrome, which is exactly what this avoids.
 * Still calls wp_head()/wp_footer() so WooCommerce/Paymob's own scripts,
 * styles, and nonces keep working — only the surrounding decoration changes.
 */

if (!defined('ABSPATH')) {
    exit;
}
?><!DOCTYPE html>
<html <?php language_attributes(); ?>>
<head>
<meta charset="<?php bloginfo('charset'); ?>">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title><?php wp_title(''); ?></title>
<?php wp_head(); ?>
<style>
    body{margin:0;background:#FEFDFA;font-family:"Cairo","Tajawal","Segoe UI",system-ui,sans-serif;color:#433131}
    .styliiiish-minimal-header{
        display:flex;align-items:center;justify-content:space-between;
        padding:18px 24px;background:#fff;border-bottom:1px solid #EFE7E4;
    }
    .styliiiish-minimal-brand{display:flex;align-items:center;gap:8px;font-size:20px;font-weight:700;color:#2F1014;text-decoration:none}
    .styliiiish-minimal-secure{
        display:flex;align-items:center;gap:6px;font-size:12.5px;font-weight:600;
        color:#3F7160;background:#F1F7F3;padding:6px 12px;border-radius:999px;
    }
    .styliiiish-minimal-main{max-width:900px;margin:0 auto;padding:32px 24px}
    .styliiiish-minimal-footer{background:#2F1014;padding:18px 24px;text-align:center;font-size:11.5px;color:#C7ABA6;margin-top:40px}
    .styliiiish-minimal-footer a{color:#fff;text-decoration:none}
    /* ---- order-pay / order summary page (overrides the store theme's two-column checkout) ---- */
    .styliiiish-minimal-main{max-width:640px;padding:28px 16px 8px}
    .styliiiish-minimal-main::after{content:"";display:block;clear:both}
    .styliiiish-pay-head{text-align:center;margin:0 0 20px}
    .styliiiish-pay-head h1{font-size:22px;margin:0 0 6px;color:#2F1014;font-weight:700}
    .styliiiish-pay-head p{margin:0;font-size:13.5px;color:#8A7470}
    .styliiiish-minimal-main .woocommerce{width:auto!important;max-width:none!important}
    .styliiiish-minimal-main #order_review,
    .styliiiish-minimal-main form#order_review{float:none!important;width:100%!important;max-width:100%!important;margin:0!important;padding:0!important}
    .styliiiish-minimal-main .woocommerce-notices-wrapper:empty{display:none}

    /* order lines */
    .styliiiish-minimal-main table.shop_table{width:100%!important;border-collapse:separate!important;border-spacing:0;background:#fff;border:1px solid #EFE7E4!important;border-radius:14px!important;overflow:hidden;margin:0 0 16px!important;table-layout:auto!important;font-size:14px}
    .styliiiish-minimal-main table.shop_table th,
    .styliiiish-minimal-main table.shop_table td{padding:12px 16px!important;border:0!important;border-top:1px solid #F3ECE9!important;background:transparent!important;color:#433131!important;vertical-align:top!important;word-break:normal!important;overflow-wrap:normal!important;text-align:start}
    .styliiiish-minimal-main table.shop_table thead th{border-top:0!important;background:#FBF7F5!important;font-size:12px!important;text-transform:uppercase;letter-spacing:.04em;color:#8A7470!important;font-weight:700!important}
    .styliiiish-minimal-main table.shop_table .product-quantity{white-space:nowrap;text-align:center;width:1%}
    .styliiiish-minimal-main table.shop_table .product-total,
    .styliiiish-minimal-main table.shop_table .product-subtotal,
    .styliiiish-minimal-main table.shop_table tfoot td{text-align:end!important;white-space:nowrap;width:1%}
    .styliiiish-minimal-main table.shop_table td.product-name{font-weight:700;color:#2F1014!important}
    .styliiiish-minimal-main .wc-item-meta{list-style:none!important;margin:10px 0 0!important;padding:10px 12px!important;background:#FBF7F5;border-radius:10px;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:4px 16px;font-weight:400}
    .styliiiish-minimal-main .wc-item-meta li{display:flex;gap:6px;margin:0!important;font-size:12.5px;line-height:1.5;color:#6B5652}
    .styliiiish-minimal-main table.shop_table td.product-name{width:auto!important}
    .styliiiish-minimal-main .wc-item-meta li{justify-content:space-between}
    .styliiiish-minimal-main .wc-item-meta li,.styliiiish-minimal-main .wc-item-meta li *{word-break:normal!important;overflow-wrap:normal!important;white-space:nowrap}
    /* two per row; a long value (condition, notes) takes the whole row and wraps instead of covering its neighbour */
    .styliiiish-minimal-main .wc-item-meta{display:flex!important;flex-wrap:wrap;gap:4px 18px}
    .styliiiish-minimal-main .wc-item-meta li{flex:1 1 calc(50% - 9px);min-width:fit-content;box-sizing:border-box;justify-content:flex-start}
    .styliiiish-minimal-main .wc-item-meta li p{white-space:normal!important;overflow-wrap:anywhere!important}
    .styliiiish-minimal-main .wc-item-meta li strong{font-weight:600;color:#8A7470;white-space:normal}
    .styliiiish-minimal-main .wc-item-meta li p{margin:0!important;display:inline}
    .styliiiish-minimal-main table.shop_table tfoot th{font-size:14px!important;font-weight:600!important;color:#433131!important}
    .styliiiish-minimal-main table.shop_table tfoot tr:last-child th,
    .styliiiish-minimal-main table.shop_table tfoot tr:last-child td{font-size:16px!important;font-weight:700!important;color:#2F1014!important}
    .styliiiish-minimal-main .woocommerce-Price-amount{color:inherit!important;font-weight:inherit}

    /* payment methods */
    .styliiiish-minimal-main #payment{background:#fff!important;border:1px solid #EFE7E4!important;border-radius:14px!important;padding:0!important;margin:0!important}
    .styliiiish-minimal-main #payment ul.payment_methods{list-style:none!important;margin:0!important;padding:8px!important;border:0!important}
    .styliiiish-minimal-main #payment ul.payment_methods li{margin:0!important;padding:12px 12px!important;border-radius:10px;line-height:1.5!important;background:transparent!important;list-style:none!important}
    .styliiiish-minimal-main #payment ul.payment_methods li + li{border-top:1px solid #F3ECE9}
    .styliiiish-minimal-main #payment ul.payment_methods li > label{display:inline!important;font-weight:600;color:#2F1014;font-size:14.5px;cursor:pointer}
    .styliiiish-minimal-main #payment ul.payment_methods li input[type=radio]{margin:0 8px 0 0!important;accent-color:#BA5D70;vertical-align:middle}
    .styliiiish-minimal-main #payment ul.payment_methods li img{max-height:18px!important;width:auto!important;float:none!important;margin:0 6px!important;vertical-align:middle;display:inline-block}
    .styliiiish-minimal-main #payment div.payment_box{background:#FBF7F5!important;color:#6B5652!important;border:0!important;border-radius:10px!important;margin:10px 0 0!important;padding:10px 12px!important;font-size:13px!important}
    .styliiiish-minimal-main #payment div.payment_box::before{display:none!important}
    .styliiiish-minimal-main #payment div.payment_box p{margin:0!important}
    .styliiiish-minimal-main #payment .form-row.place-order{padding:14px 16px 16px!important;margin:0!important;border-top:1px solid #F3ECE9;background:transparent!important;float:none!important;width:auto!important}
    .styliiiish-minimal-main .woocommerce-privacy-policy-text p{font-size:12px!important;color:#8A7470!important;margin:0 0 10px!important;line-height:1.6}
    .styliiiish-minimal-main .woocommerce-terms-and-conditions-wrapper a,
    .styliiiish-minimal-main .woocommerce-privacy-policy-text a{color:#BA5D70!important}
    .styliiiish-minimal-main .woocommerce-form__label-for-checkbox{display:flex!important;align-items:flex-start;gap:8px;font-size:13px!important;color:#433131!important;margin:0 0 14px!important}
    .styliiiish-minimal-main .woocommerce-form__label-for-checkbox input{margin:3px 0 0!important;accent-color:#BA5D70}
    .styliiiish-minimal-main #place_order{float:none!important;width:100%!important;display:block!important;background:#BA5D70!important;border:0!important;color:#fff!important;border-radius:12px!important;padding:14px 18px!important;font-size:15.5px!important;font-weight:700!important;cursor:pointer;box-shadow:none!important;text-transform:none!important;letter-spacing:0!important}
    .styliiiish-minimal-main #place_order:hover{background:#A34C5F!important}

    /* the summary-only view (order number / date / total) */
    .styliiiish-minimal-main ul.order_details,
    .styliiiish-minimal-main ul.woocommerce-order-overview{display:grid!important;grid-template-columns:repeat(3,minmax(0,1fr));gap:0;list-style:none!important;margin:0 0 16px!important;padding:0!important;background:#fff;border:1px solid #EFE7E4!important;border-radius:14px}
    .styliiiish-minimal-main ul.order_details li{float:none!important;margin:0!important;padding:14px 16px!important;border:0!important;border-inline-start:1px solid #F3ECE9!important;font-size:11.5px!important;text-transform:uppercase;color:#8A7470}
    .styliiiish-minimal-main ul.order_details li:first-child{border-inline-start:0!important}
    .styliiiish-minimal-main ul.order_details li strong{display:block;margin-top:4px;font-size:15px!important;text-transform:none;color:#2F1014}

    .styliiiish-minimal-footer{margin-top:32px}

    @media (max-width:560px){
      .styliiiish-minimal-header{padding:14px 16px}
      .styliiiish-minimal-brand{font-size:18px}
      .styliiiish-minimal-main{padding:20px 12px 4px}
      .styliiiish-pay-head h1{font-size:19px}
      .styliiiish-minimal-main table.shop_table th,
      .styliiiish-minimal-main table.shop_table td{padding:10px 12px!important}
      .styliiiish-minimal-main .wc-item-meta{grid-template-columns:1fr 1fr;gap:3px 10px;padding:8px 10px!important}
      .styliiiish-minimal-main table.shop_table,
      .styliiiish-minimal-main table.shop_table tbody,
      .styliiiish-minimal-main table.shop_table tfoot{display:block!important;width:100%!important;box-sizing:border-box}
      .styliiiish-minimal-main table.shop_table thead{display:none!important}
      .styliiiish-minimal-main table.shop_table tbody tr{display:flex!important;flex-wrap:wrap;align-items:baseline;border-top:1px solid #F3ECE9}
      .styliiiish-minimal-main table.shop_table tbody tr:first-child{border-top:0}
      .styliiiish-minimal-main table.shop_table tbody td{display:block!important;border-top:0!important}
      .styliiiish-minimal-main table.shop_table tbody td.product-name{flex:1 1 100%;padding-bottom:4px!important}
      .styliiiish-minimal-main table.shop_table tbody td.product-quantity{flex:1 1 auto;text-align:start!important;width:auto!important;padding-top:4px!important}
      .styliiiish-minimal-main table.shop_table tbody td.product-subtotal,
      .styliiiish-minimal-main table.shop_table tbody td.product-total{flex:0 0 auto;width:auto!important;padding-top:4px!important;font-weight:700;margin-inline-start:auto}
      .styliiiish-minimal-main table.shop_table tfoot tr{display:flex!important;justify-content:space-between;align-items:baseline;border-top:1px solid #F3ECE9}
      .styliiiish-minimal-main table.shop_table tfoot th,
      .styliiiish-minimal-main table.shop_table tfoot td{display:block!important;border-top:0!important;width:auto!important}
      .styliiiish-minimal-main table.shop_table td::before{display:none!important}
      .styliiiish-minimal-main .wc-item-meta li{white-space:normal}
      .styliiiish-minimal-main ul.order_details{grid-template-columns:1fr}
      .styliiiish-minimal-main ul.order_details li{border-inline-start:0!important;border-top:1px solid #F3ECE9!important}
      .styliiiish-minimal-main ul.order_details li:first-child{border-top:0!important}
    }
</style>
</head>
<body <?php body_class(); ?>>
<?php wp_body_open(); ?>

<div class="styliiiish-minimal-header">
    <a href="<?php echo esc_url(home_url('/')); ?>" class="styliiiish-minimal-brand">
        <svg width="26" height="29" viewBox="0 0 40 44" fill="none" aria-hidden="true">
            <path d="M28 7c-4-3-11-3-14 1-3 3.4-2 8 2 10.4l7 4.2c4 2.4 5 7 2 10.4-3 4-10 4-14 1" stroke="#BA5D70" stroke-width="3.4" stroke-linecap="round" />
            <path d="M11 37c4 3 11 3 14-1 3-3.4 2-8-2-10.4l-7-4.2C12 19 11 14.4 14 11c3-4 10-4 14-1" stroke="#3F7160" stroke-width="3.4" stroke-linecap="round" opacity=".85" />
        </svg>
        <span>Styliiiish</span>
    </a>
    <span class="styliiiish-minimal-secure">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="10" width="16" height="10" rx="2" /><path d="M8 10V7a4 4 0 0 1 8 0v3" /></svg>
        <?php echo esc_html__('Secure Payment', 'styliiiish'); ?>
    </span>
</div>

<main class="styliiiish-minimal-main">
    <?php
    $styliiiishPayOrderId = absint(get_query_var('order-pay'));
    if ($styliiiishPayOrderId && isset($_GET['pay_for_order'])) : ?>
        <div class="styliiiish-pay-head">
            <h1><?php echo esc_html__('Complete your payment', 'styliiiish'); ?></h1>
            <p><?php echo esc_html(sprintf(__('Order #%d · choose how you want to pay', 'styliiiish'), $styliiiishPayOrderId)); ?></p>
        </div>
    <?php endif; ?>
    <?php while (have_posts()) : the_post(); the_content(); endwhile; ?>
</main>

<div class="styliiiish-minimal-footer">
    &copy; <?php echo esc_html(date('Y')); ?> Styliiiish &middot;
    <a href="mailto:info@zijtech.com">info@zijtech.com</a>
</div>

<?php wp_footer(); ?>
</body>
</html>
