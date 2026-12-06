import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

const control = "inline-flex items-center justify-center gap-2 rounded-md text-sm font-medium transition-colors [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0";
const buttonVariants = cva(
  "cursor-pointer focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 disabled:pointer-events-none disabled:opacity-50 disabled:cursor-not-allowed",
  {
    variants: {
      variant: {
        unstyled: "",
        default: `${control} bg-primary text-primary-foreground shadow hover:bg-primary/90`,
        destructive: `${control} bg-destructive text-destructive-foreground shadow-sm hover:bg-destructive/90`,
        outline:
          `${control} border border-input bg-background shadow-sm hover:bg-accent hover:text-accent-foreground`,
        secondary: `${control} bg-secondary text-secondary-foreground shadow-sm hover:bg-secondary/80`,
        ghost: `${control} hover:bg-accent hover:text-accent-foreground`,
        link: `${control} text-brand-text underline-offset-4 hover:underline`,
      },
      size: {
        content: "",
        default: "min-h-11 px-4 py-2",
        sm: "min-h-11 rounded-md px-3 text-xs",
        lg: "min-h-12 rounded-md px-8",
        icon: "size-11",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button";
    return (
      <Comp className={cn(buttonVariants({ variant, size, className }))} ref={ref} {...props} />
    );
  },
);
Button.displayName = "Button";

export { Button, buttonVariants };
