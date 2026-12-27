import type { ProviderContact, ReportEvidenceSource } from '../services/report/types.js';
import { readBoundedPublisherText } from './storefront-price.js';

const indiaResources = [
  { title: 'NSIC MSME Global Mart', url: 'https://www.msmemart.com/member/aboutus/89654/nsic',
    anchors: [/National Small Industries Corporation/i, /Business to Business/i],
    passage: 'NSIC describes its MSME Global Mart as a business-to-business portal. Use it to find supplier leads and confirm each vendor’s capabilities directly.' },
  { title: 'National Career Service', url: 'https://ncs.gov.in/udyamRegistration',
    anchors: [/National Career Service/i, /Udyam Registration/i],
    passage: 'The National Career Service portal provides information on Udyam registration. Use the portal as a starting point for employer services and official business guidance.' },
];

const footwearResources = [
  { title: 'FDDI Hyderabad campus', url: 'https://fddiindia.com/campus-hyderabad',
    anchors: [/Footwear Design/i, /Hyderabad/i],
    passage: 'FDDI identifies footwear design among its Hyderabad campus programmes. Ask the campus about relevant training and industry contacts for prototyping or hiring.' },
  { title: 'Bureau of Indian Standards compulsory certification', url: 'https://www.bis.gov.in/product-certification/products-under-compulsory-certification/?lang=en',
    anchors: [/Compulsory Certification/i, /Quality Control Orders/i],
    passage: 'BIS publishes categories covered by compulsory certification and Quality Control Orders. Check the current standard and scope for the exact product and materials before sale.' },
];

interface ResourcePage {
  title: string; url: string; anchors: RegExp[]; passage: string;
  contact?: ProviderContact;
  capability?: { url: string; anchors: RegExp[] };
}

const staffing: ResourcePage[] = [
  { title: 'TeamLease employer enquiries', url: 'https://group.teamlease.com/contact-us/', anchors: [/contract staffing/i, /temporary staffing/i],
    passage: 'TeamLease’s employer contact page offers contract staffing and temporary staffing enquiries in India.',
    contact: { organisation: 'TeamLease', role: 'Contract and temporary staffing', location: 'India', channel: 'Employer enquiry form',
      ask: 'Send the worksite, shift pattern, skills, start date and headcount. Ask for an itemised quote, payroll responsibility and replacement terms.' } },
];

const hyderabadStaffing: ResourcePage = {
  title: 'Randstad Hyderabad office', url: 'https://www.randstad.in/our-offices/recruitment-agency-hyderabad_640/', anchors: [/Randstad India/i, /Hyderabad/i, /manufacturing/i],
  passage: 'Randstad lists a Hyderabad recruitment office and includes manufacturing among the sectors listed on the office page.',
  contact: { organisation: 'Randstad India', role: 'Local recruitment', location: 'Hyderabad', channel: 'Hyderabad office listing',
    ask: 'Ask whether the office covers the role and contract type. Request a timeline, fee and candidate replacement terms.' },
};

const footwearProviders: ResourcePage[] = [
  { title: 'JFF Footwear private label and OEM', url: 'https://www.jffstores.com/oem/', anchors: [/Rayachoty/i, /OEM Manufacturing/i, /WhatsApp/i],
    passage: 'JFF Footwear advertises private-label and OEM manufacturing from Rayachoty and offers a quote enquiry through its OEM page.',
    contact: { organisation: 'JFF Footwear', role: 'Footwear OEM and private label', location: 'Rayachoty, Andhra Pradesh', channel: 'OEM enquiry and quote page',
      ask: 'Send a sketch and proposed materials. Ask about prototype cost, minimums by size and colour, delivery to your market and written confirmation for every material and adhesive.' } },
  { title: 'Condor Footwear contract manufacturing', url: 'https://www.condorgroup.in/partner-us/contract-manufacturing/', anchors: [/contract manufacturing/i, /private label/i, /Surat/i],
    passage: 'Condor Footwear lists private-label and contract manufacturing enquiries and provides a Surat address.',
    contact: { organisation: 'Condor Footwear Group', role: 'Footwear contract manufacturing', location: 'Surat, Gujarat', channel: 'Design and manufacturing enquiry',
      ask: 'Ask whether it takes a pilot order for this construction. Request a sample quote, tooling ownership, minimum quantity and defect handling in writing.' } },
];

const hyderabadFootwear: ResourcePage = {
  title: 'FDDI Hyderabad campus contact', url: 'https://fddiindia.com/contact', anchors: [/Hyderabad/i, /hyderabadcampus(?:@|\[at\])fddiindia/i],
  passage: 'FDDI publishes a Hyderabad campus office and a campus enquiries email for direct contact.',
  contact: { organisation: 'FDDI Hyderabad', role: 'Footwear design and training contact', location: 'Hyderabad', channel: 'Campus enquiries', email: 'hyderabadcampus@fddiindia.com',
    ask: 'Ask about footwear sampling, material testing and introductions to trained pattern makers or graduates. Confirm which services the campus offers to outside founders.' },
};

const hyderabadHardware: ResourcePage = {
  title: 'T-Works product development enquiries', url: 'https://tworks.telangana.gov.in/contact', anchors: [/prototyping/i, /Hyderabad/i, /enquiries@tworks\.in/i],
  passage: 'T-Works lists a Hyderabad office and a public enquiries email for product development, engineering and prototyping.',
  contact: { organisation: 'T-Works', role: 'Hardware prototyping and fabrication', location: 'Hyderabad', channel: 'Engineering and prototyping enquiries', email: 'enquiries@tworks.in',
    ask: 'Send drawings, dimensions, materials and quantities. Ask which workshop can handle the sample, what files it needs, and the price and lead time.' },
};

const hyderabadSoftware: ResourcePage = {
  title: 'ValueLabs technology project enquiries', url: 'https://www.valuelabs.com/contact-us/', anchors: [/Hyderabad/i, /contactus@valuelabs\.com/i],
  capability: { url: 'https://www.valuelabs.com/services/custom-software-development/', anchors: [/custom software development/i, /software application developers|software product development/i] },
  passage: 'ValueLabs publishes a Hyderabad business enquiry channel and lists custom software development on its services page.',
  contact: { organisation: 'ValueLabs', role: 'Custom software development', location: 'Hyderabad', channel: 'Technology project enquiries', email: 'contactus@valuelabs.com',
    ask: 'Share the workflow, deliverables and integration needs. Ask for a discovery quote, minimum project size, code ownership, hosting costs and post-launch support.' },
};

async function verifyPage(url: string, anchors: RegExp[], signal: AbortSignal, transport: typeof fetch) {
  const html = await readBoundedPublisherText(new URL(url), signal, 1024 * 1024, transport);
  const text = html.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ').replaceAll(/\s+/g, ' ');
  return anchors.every(anchor => anchor.test(text));
}

export async function collectBusinessResources(location: string, topic: string, signal: AbortSignal, transport = fetch) {
  if (!/\b(?:India|Hyderabad|Telangana)\b/i.test(location)) return [];
  const footwear = /\b(?:footwe?ar|shoes|sandals)\b/i.test(topic);
  const hyderabad = /\bHyderabad\b/i.test(location);
  const software = /\b(?:software|SaaS|e-commerce|ecommerce|website|app development|developer)\b/i.test(topic);
  const hardware = /\b(?:hardware|electronics|fabrication|prototype|tooling|machinery)\b/i.test(topic);
  const resources: ResourcePage[] = [
    ...indiaResources, ...staffing, ...(hyderabad ? [hyderabadStaffing] : []),
    ...(footwear ? footwearProviders : []), ...(footwear && hyderabad ? [...footwearResources, hyderabadFootwear] : []),
    ...((hardware || footwear) && hyderabad ? [hyderabadHardware] : []), ...(software && hyderabad ? [hyderabadSoftware] : []),
  ];
  const verified = await Promise.all(resources.map(async candidate => {
    try {
      if (!await verifyPage(candidate.url, candidate.anchors, signal, transport)) return null;
      if (candidate.capability && !await verifyPage(candidate.capability.url, candidate.capability.anchors, signal, transport)) return null;
      const result: Omit<ReportEvidenceSource, 'sourceId'> = { title: `Verified resource · ${candidate.title}`, sourceUrl: candidate.url,
        fetchedAt: new Date().toISOString(), passage: candidate.passage, ...(candidate.contact && { contact: candidate.contact }) };
      return result;
    } catch {
      signal.throwIfAborted();
      return null;
    }
  }));
  return verified.filter((source): source is Omit<ReportEvidenceSource, 'sourceId'> => source !== null);
}
